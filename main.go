package main

import (
	"context"
	"crypto/sha1"
	"embed"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	neturl "net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/kkdai/youtube/v2"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed all:frontend/dist
var assets embed.FS

// ---------------------------------------------------------------------------
// Types shared with the frontend (Wails generates TS models for these)
// ---------------------------------------------------------------------------

// StreamInfo describes one downloadable format of a video.
type StreamInfo struct {
	ID           string `json:"id"`      // unique per video: index into the format list
	Variant      string `json:"variant"` // e.g. "DRC" or an audio language, from the URL's xtags
	Available    bool   `json:"available"`
	Itag         int    `json:"itag"`
	Kind         string `json:"kind"` // "muxed" (audio+video), "video", or "audio"
	MimeType     string `json:"mimeType"`
	Container    string `json:"container"`
	QualityLabel string `json:"qualityLabel"`
	AudioQuality string `json:"audioQuality"`
	Bitrate      int    `json:"bitrate"`
	FPS          int    `json:"fps"`
	Width        int    `json:"width"`
	Height       int    `json:"height"`
	Size         int64  `json:"size"`
}

// VideoInfo is the result of fetching a URL.
type VideoInfo struct {
	ID          string       `json:"id"`
	URL         string       `json:"url"`
	Title       string       `json:"title"`
	Author      string       `json:"author"`
	DurationSec int          `json:"durationSec"`
	Views       int          `json:"views"`
	Thumbnail   string       `json:"thumbnail"`
	Streams     []StreamInfo `json:"streams"`
}

// DownloadInfo is a snapshot of a download's state, emitted as "download:update".
type DownloadInfo struct {
	ID         string  `json:"id"`
	VideoID    string  `json:"videoId"`
	Title      string  `json:"title"`
	Thumbnail  string  `json:"thumbnail"`
	Quality    string  `json:"quality"`
	FilePath   string  `json:"filePath"`
	Status     string  `json:"status"` // queued | downloading | completed | failed | canceled
	Error      string  `json:"error"`
	Downloaded int64   `json:"downloaded"`
	Total      int64   `json:"total"`
	Speed      float64 `json:"speed"` // bytes/sec
	StartedAt  int64   `json:"startedAt"`
	FinishedAt int64   `json:"finishedAt"`
}

// MediaFile is a playable file shown in the Library tab.
type MediaFile struct {
	ID        string `json:"id"`  // opaque token; the file is served at /media/<id>
	URL       string `json:"url"` // "/media/<id>"
	Name      string `json:"name"`
	Path      string `json:"path"`
	Size      int64  `json:"size"`
	Modified  int64  `json:"modified"` // unix ms
	Kind      string `json:"kind"`     // "video" or "audio"
	Container string `json:"container"`
	Title     string `json:"title"`     // original video title, if downloaded this session
	Thumbnail string `json:"thumbnail"` // YouTube thumbnail, if downloaded this session
}

type download struct {
	info   DownloadInfo
	cancel context.CancelFunc
}

// ---------------------------------------------------------------------------
// App (bound to the frontend)
// ---------------------------------------------------------------------------

type App struct {
	ctx    context.Context
	client youtube.Client

	mu        sync.Mutex
	videos    map[string]*youtube.Video // cache: video ID -> metadata
	blocked   map[string]map[int]bool   // video ID -> format index -> probe got 403
	downloads map[string]*download
	media     map[string]string // media ID -> absolute path the webview may load
}

func NewApp() *App {
	return &App{
		videos:    map[string]*youtube.Video{},
		blocked:   map[string]map[int]bool{},
		downloads: map[string]*download{},
		media:     map[string]string{},
	}
}

func (a *App) startup(ctx context.Context) { a.ctx = ctx }

func (a *App) shutdown(ctx context.Context) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, d := range a.downloads {
		if d.cancel != nil {
			d.cancel()
		}
	}
}

// GetVideoInfo fetches metadata and the list of available streams for a URL.
func (a *App) GetVideoInfo(url string) (VideoInfo, error) {
	url = strings.TrimSpace(url)
	if url == "" {
		return VideoInfo{}, errors.New("please enter a YouTube URL")
	}
	ctx, cancel := context.WithTimeout(a.ctx, 30*time.Second)
	defer cancel()

	v, err := a.client.GetVideoContext(ctx, url)
	if err != nil {
		return VideoInfo{}, friendlyError(fmt.Errorf("could not load video: %w", err))
	}

	// YouTube sometimes lists formats in duplicate (same itag and variant).
	// Drop exact duplicates so every stream the user sees is distinct.
	seen := map[string]bool{}
	formats := v.Formats[:0:0]
	for _, f := range v.Formats {
		key := fmt.Sprintf("%d|%s", f.ItagNo, xtags(f.URL))
		if seen[key] {
			continue
		}
		seen[key] = true
		formats = append(formats, f)
	}
	v.Formats = formats

	blocked := a.probeFormats(ctx, v)

	a.mu.Lock()
	a.videos[v.ID] = v
	a.blocked[v.ID] = blocked
	a.mu.Unlock()

	info := VideoInfo{
		ID:          v.ID,
		URL:         url,
		Title:       v.Title,
		Author:      v.Author,
		DurationSec: int(v.Duration.Seconds()),
		Views:       v.Views,
		Thumbnail:   bestThumbnail(v),
		Streams:     []StreamInfo{},
	}
	for i, f := range v.Formats {
		si := toStreamInfo(f)
		si.ID = strconv.Itoa(i)
		si.Available = !blocked[i]
		info.Streams = append(info.Streams, si)
	}
	sort.SliceStable(info.Streams, func(i, j int) bool {
		ki, kj := kindRank(info.Streams[i].Kind), kindRank(info.Streams[j].Kind)
		if ki != kj {
			return ki < kj
		}
		if info.Streams[i].Available != info.Streams[j].Available {
			return info.Streams[i].Available
		}
		if info.Streams[i].Height != info.Streams[j].Height {
			return info.Streams[i].Height > info.Streams[j].Height
		}
		return info.Streams[i].Bitrate > info.Streams[j].Bitrate
	})
	return info, nil
}

// ChooseFolder opens the native directory picker. Returns "" if canceled.
func (a *App) ChooseFolder(current string) (string, error) {
	return runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title:                "Choose download folder",
		DefaultDirectory:     current,
		CanCreateDirectories: true,
	})
}

// DefaultFolder returns the user's Downloads directory (or home as a fallback).
func (a *App) DefaultFolder() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	dl := filepath.Join(home, "Downloads")
	if st, err := os.Stat(dl); err == nil && st.IsDir() {
		return dl
	}
	return home
}

// StartDownload begins downloading the given stream in the background and
// returns the new download's ID. Progress is reported via "download:update".
func (a *App) StartDownload(videoID string, streamID string, folder string) (string, error) {
	if folder == "" {
		return "", errors.New("please choose a download folder")
	}
	if st, err := os.Stat(folder); err != nil || !st.IsDir() {
		return "", fmt.Errorf("folder does not exist: %s", folder)
	}

	a.mu.Lock()
	v, ok := a.videos[videoID]
	a.mu.Unlock()
	if !ok {
		return "", errors.New("video info expired, fetch the URL again")
	}
	idx, err := strconv.Atoi(streamID)
	if err != nil || idx < 0 || idx >= len(v.Formats) {
		return "", errors.New("that stream is no longer available, fetch the URL again")
	}
	format := &v.Formats[idx]

	si := toStreamInfo(*format)
	quality := si.QualityLabel
	if si.Kind == "audio" {
		quality = "audio " + strings.ToLower(strings.TrimPrefix(si.AudioQuality, "AUDIO_QUALITY_"))
	}
	name := sanitizeFilename(v.Title)
	if si.Kind != "muxed" {
		name += " (" + strings.TrimSpace(si.Kind+" "+si.QualityLabel+" "+si.Variant) + ")"
	}
	if si.Variant != "" {
		quality += " " + si.Variant
	}

	ctx, cancel := context.WithCancel(a.ctx)
	d := &download{
		info: DownloadInfo{
			ID:        uuid.NewString(),
			VideoID:   v.ID,
			Title:     v.Title,
			Thumbnail: bestThumbnail(v),
			Quality:   quality + " · " + si.Container,
			Status:    "queued",
			Total:     format.ContentLength,
			StartedAt: time.Now().UnixMilli(),
		},
		cancel: cancel,
	}
	a.mu.Lock()
	// Reserve the path under the lock so concurrent downloads never collide.
	d.info.FilePath = a.uniquePathLocked(filepath.Join(folder, name+"."+si.Container))
	a.downloads[d.info.ID] = d
	a.mu.Unlock()
	a.emit(d)

	go a.run(ctx, d, v, format)
	return d.info.ID, nil
}

// CancelDownload stops an in-flight download.
func (a *App) CancelDownload(id string) error {
	a.mu.Lock()
	d, ok := a.downloads[id]
	a.mu.Unlock()
	if !ok {
		return errors.New("download not found")
	}
	d.cancel()
	return nil
}

// ListDownloads returns all known downloads, newest first.
func (a *App) ListDownloads() []DownloadInfo {
	a.mu.Lock()
	defer a.mu.Unlock()
	out := make([]DownloadInfo, 0, len(a.downloads))
	for _, d := range a.downloads {
		out = append(out, d.info)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].StartedAt > out[j].StartedAt })
	return out
}

// ClearFinished removes completed, failed and canceled downloads from the list.
func (a *App) ClearFinished() []DownloadInfo {
	a.mu.Lock()
	for id, d := range a.downloads {
		switch d.info.Status {
		case "completed", "failed", "canceled":
			delete(a.downloads, id)
		}
	}
	a.mu.Unlock()
	return a.ListDownloads()
}

// RevealFile opens the folder containing a finished download.
func (a *App) RevealFile(path string) {
	runtime.BrowserOpenURL(a.ctx, "file://"+filepath.Dir(path))
}

// ListLibrary returns playable media files: everything finished this session
// plus audio/video files sitting directly in the given folder. Newest first.
func (a *App) ListLibrary(folder string) []MediaFile {
	a.mu.Lock()
	type meta struct{ title, thumb string }
	known := map[string]meta{}
	paths := []string{}
	for _, d := range a.downloads {
		if d.info.Status == "completed" {
			known[d.info.FilePath] = meta{d.info.Title, d.info.Thumbnail}
			paths = append(paths, d.info.FilePath)
		}
	}
	a.mu.Unlock()

	if folder != "" {
		if entries, err := os.ReadDir(folder); err == nil {
			for _, e := range entries {
				if !e.IsDir() && mediaKind(e.Name()) != "" {
					paths = append(paths, filepath.Join(folder, e.Name()))
				}
			}
		}
	}

	seen := map[string]bool{}
	out := []MediaFile{}
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, p := range paths {
		p = filepath.Clean(p)
		if seen[p] {
			continue
		}
		seen[p] = true
		st, err := os.Stat(p)
		if err != nil || st.IsDir() {
			continue
		}
		id := mediaID(p)
		a.media[id] = p
		m := known[p]
		out = append(out, MediaFile{
			ID:        id,
			URL:       "/media/" + id,
			Name:      filepath.Base(p),
			Path:      p,
			Size:      st.Size(),
			Modified:  st.ModTime().UnixMilli(),
			Kind:      mediaKind(p),
			Container: strings.TrimPrefix(strings.ToLower(filepath.Ext(p)), "."),
			Title:     m.title,
			Thumbnail: m.thumb,
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Modified > out[j].Modified })
	return out
}

// ServeHTTP serves registered media files to the webview at /media/<id>.
// Only files returned by ListLibrary can be loaded; http.ServeContent handles
// Range requests so the player can seek.
// It lives on its own type so Wails doesn't expose it as a JS binding.
type mediaHandler struct{ a *App }

func (h mediaHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	a := h.a
	id, ok := strings.CutPrefix(r.URL.Path, "/media/")
	if !ok {
		http.NotFound(w, r)
		return
	}
	a.mu.Lock()
	p, ok := a.media[id]
	a.mu.Unlock()
	if !ok {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(p)
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if ct := mime.TypeByExtension(filepath.Ext(p)); ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	http.ServeContent(w, r, st.Name(), st.ModTime(), f)
}

func mediaID(path string) string {
	sum := sha1.Sum([]byte(path))
	return hex.EncodeToString(sum[:10])
}

func mediaKind(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".mp4", ".webm", ".mov", ".m4v", ".3gp", ".mkv":
		return "video"
	case ".m4a", ".mp3", ".aac", ".opus", ".ogg", ".wav", ".flac":
		return "audio"
	}
	return ""
}

// ---------------------------------------------------------------------------
// Download worker
// ---------------------------------------------------------------------------

func (a *App) run(ctx context.Context, d *download, v *youtube.Video, f *youtube.Format) {
	defer d.cancel()
	tmp := d.info.FilePath + ".part"

	fail := func(err error) {
		os.Remove(tmp)
		a.mu.Lock()
		if errors.Is(err, context.Canceled) || ctx.Err() != nil {
			d.info.Status = "canceled"
		} else {
			d.info.Status = "failed"
			d.info.Error = friendlyError(err).Error()
		}
		d.info.Speed = 0
		d.info.FinishedAt = time.Now().UnixMilli()
		status, msg := d.info.Status, d.info.Title+": "+d.info.Error
		a.mu.Unlock()
		a.emit(d)
		if status == "failed" {
			runtime.EventsEmit(a.ctx, "download:error", msg)
		}
	}

	stream, size, err := a.client.GetStreamContext(ctx, v, f)
	if err != nil {
		fail(err)
		return
	}
	defer stream.Close()

	out, err := os.Create(tmp)
	if err != nil {
		fail(err)
		return
	}

	a.mu.Lock()
	d.info.Status = "downloading"
	if size > 0 {
		d.info.Total = size
	}
	a.mu.Unlock()
	a.emit(d)

	pw := &progressWriter{a: a, d: d, last: time.Now()}
	_, err = io.Copy(io.MultiWriter(out, pw), &ctxReader{ctx: ctx, r: stream})
	closeErr := out.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		fail(err)
		return
	}
	if err := os.Rename(tmp, d.info.FilePath); err != nil {
		fail(err)
		return
	}

	a.mu.Lock()
	d.info.Status = "completed"
	d.info.Speed = 0
	if d.info.Total < d.info.Downloaded {
		d.info.Total = d.info.Downloaded
	}
	d.info.FinishedAt = time.Now().UnixMilli()
	a.mu.Unlock()
	a.emit(d)
}

func (a *App) emit(d *download) {
	a.mu.Lock()
	snap := d.info
	a.mu.Unlock()
	runtime.EventsEmit(a.ctx, "download:update", snap)
}

// progressWriter counts bytes and emits throttled progress events.
type progressWriter struct {
	a         *App
	d         *download
	last      time.Time
	lastBytes int64
}

func (p *progressWriter) Write(b []byte) (int, error) {
	p.a.mu.Lock()
	p.d.info.Downloaded += int64(len(b))
	now := time.Now()
	elapsed := now.Sub(p.last)
	shouldEmit := elapsed >= 250*time.Millisecond
	if shouldEmit {
		p.d.info.Speed = float64(p.d.info.Downloaded-p.lastBytes) / elapsed.Seconds()
		p.lastBytes = p.d.info.Downloaded
		p.last = now
	}
	p.a.mu.Unlock()
	if shouldEmit {
		p.a.emit(p.d)
	}
	return len(b), nil
}

// probeFormats asks googlevideo for the last byte of each stream. For some
// videos YouTube only serves the beginning of a stream to clients without a
// PO token and returns 403 past that point (how far varies per stream). Those
// are reported as blocked so the UI can say so before a download fails.
func (a *App) probeFormats(ctx context.Context, v *youtube.Video) map[int]bool {
	blocked := map[int]bool{}
	var mu sync.Mutex
	var wg sync.WaitGroup
	sem := make(chan struct{}, 8)
	for i := range v.Formats {
		f := v.Formats[i]
		if f.URL == "" {
			continue
		}
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			if f.ContentLength <= 0 {
				return // unknown length (usually muxed itag 18), assume fine
			}
			pos := f.ContentLength - 1
			pctx, cancel := context.WithTimeout(ctx, 8*time.Second)
			defer cancel()
			req, err := http.NewRequestWithContext(pctx, http.MethodGet, f.URL, nil)
			if err != nil {
				return
			}
			req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", pos, pos))
			req.Header.Set("User-Agent", youtube.DefaultClient.UserAgent)
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				return // unknown: let the user try
			}
			io.Copy(io.Discard, resp.Body)
			resp.Body.Close()
			if resp.StatusCode == http.StatusForbidden {
				mu.Lock()
				blocked[i] = true
				mu.Unlock()
			}
		}(i)
	}
	wg.Wait()
	return blocked
}

// ctxReader aborts reads once the context is canceled.
type ctxReader struct {
	ctx context.Context
	r   io.Reader
}

func (c *ctxReader) Read(p []byte) (int, error) {
	if err := c.ctx.Err(); err != nil {
		return 0, err
	}
	return c.r.Read(p)
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

func toStreamInfo(f youtube.Format) StreamInfo {
	kind := "muxed"
	switch {
	case strings.HasPrefix(f.MimeType, "audio/"):
		kind = "audio"
	case f.AudioChannels == 0:
		kind = "video"
	}
	return StreamInfo{
		Variant:      variantLabel(f.URL),
		Available:    true,
		Itag:         f.ItagNo,
		Kind:         kind,
		MimeType:     f.MimeType,
		Container:    containerFor(f.MimeType),
		QualityLabel: f.QualityLabel,
		AudioQuality: f.AudioQuality,
		Bitrate:      f.Bitrate,
		FPS:          f.FPS,
		Width:        f.Width,
		Height:       f.Height,
		Size:         f.ContentLength,
	}
}

// xtags returns the "xtags" query value of a stream URL, which tells apart
// variants of the same itag (e.g. "drc=1" or "acont=dubbed:lang=es").
func xtags(rawURL string) string {
	u, err := neturl.Parse(rawURL)
	if err != nil {
		return ""
	}
	return u.Query().Get("xtags")
}

func variantLabel(rawURL string) string {
	var parts []string
	for _, kv := range strings.Split(xtags(rawURL), ":") {
		k, val, _ := strings.Cut(kv, "=")
		switch k {
		case "drc":
			if val == "1" {
				parts = append(parts, "DRC")
			}
		case "lang":
			parts = append(parts, val)
		case "acont":
			if val != "original" {
				parts = append(parts, val)
			}
		}
	}
	return strings.Join(parts, " ")
}

// friendlyError turns common YouTube failures into something actionable.
func friendlyError(err error) error {
	if err == nil {
		return nil
	}
	msg := err.Error()
	switch {
	case errors.Is(err, youtube.ErrRateLimited) || strings.Contains(msg, "google.com/sorry"):
		return errors.New("YouTube is rate limiting this computer. Wait a few minutes and try again")
	case strings.Contains(msg, "status code: 403"):
		return errors.New("YouTube refused this stream (HTTP 403). Try another format; Video + Audio streams are the most reliable")
	}
	return err
}

func containerFor(mime string) string {
	base := strings.TrimSpace(strings.SplitN(mime, ";", 2)[0])
	switch base {
	case "audio/mp4":
		return "m4a"
	case "video/mp4":
		return "mp4"
	case "audio/webm", "video/webm":
		return "webm"
	case "video/3gpp":
		return "3gp"
	}
	if i := strings.Index(base, "/"); i >= 0 {
		return base[i+1:]
	}
	return "bin"
}

func kindRank(k string) int {
	switch k {
	case "muxed":
		return 0
	case "video":
		return 1
	}
	return 2
}

func bestThumbnail(v *youtube.Video) string {
	var best youtube.Thumbnail
	for _, t := range v.Thumbnails {
		if t.Width >= best.Width {
			best = t
		}
	}
	return best.URL
}

func sanitizeFilename(s string) string {
	var badChars = regexp.MustCompile(`[\\/:*?"<>|\x00-\x1f]`)
	s = strings.TrimSpace(badChars.ReplaceAllString(s, "_"))
	s = strings.Trim(s, ". ")
	if r := []rune(s); len(r) > 150 {
		s = string(r[:150])
	}
	if s == "" {
		s = "video"
	}
	return s
}

// uniquePathLocked picks a filename that exists neither on disk nor in an
// active download. Caller must hold a.mu.
func (a *App) uniquePathLocked(p string) string {
	taken := func(c string) bool {
		if _, err := os.Stat(c); err == nil {
			return true
		}
		for _, d := range a.downloads {
			if d.info.FilePath == c && (d.info.Status == "queued" || d.info.Status == "downloading") {
				return true
			}
		}
		return false
	}
	if !taken(p) {
		return p
	}
	ext := filepath.Ext(p)
	base := strings.TrimSuffix(p, ext)
	for i := 1; ; i++ {
		if c := fmt.Sprintf("%s (%d)%s", base, i, ext); !taken(c) {
			return c
		}
	}
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

func main() {
	app := NewApp()
	err := wails.Run(&options.App{
		Title:     "GoYTD",
		Width:     1000,
		Height:    720,
		MinWidth:  720,
		MinHeight: 520,
		AssetServer: &assetserver.Options{Assets: assets,
			// Middleware (not Handler) so /media/ wins over Vite's SPA fallback in `wails dev`.
			Middleware: func(next http.Handler) http.Handler {
				media := mediaHandler{app}
				return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					if strings.HasPrefix(r.URL.Path, "/media/") {
						media.ServeHTTP(w, r)
						return
					}
					next.ServeHTTP(w, r)
				})
			},
		},
		BackgroundColour: &options.RGBA{R: 17, G: 17, B: 19, A: 1},
		OnStartup:        app.startup,
		OnShutdown:       app.shutdown,
		Bind:             []interface{}{app},
	})
	if err != nil {
		println("Error:", err.Error())
	}
}
