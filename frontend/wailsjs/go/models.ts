export namespace main {
	
	export class DownloadInfo {
	    id: string;
	    videoId: string;
	    title: string;
	    thumbnail: string;
	    quality: string;
	    filePath: string;
	    status: string;
	    error: string;
	    downloaded: number;
	    total: number;
	    speed: number;
	    startedAt: number;
	    finishedAt: number;
	
	    static createFrom(source: any = {}) {
	        return new DownloadInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.videoId = source["videoId"];
	        this.title = source["title"];
	        this.thumbnail = source["thumbnail"];
	        this.quality = source["quality"];
	        this.filePath = source["filePath"];
	        this.status = source["status"];
	        this.error = source["error"];
	        this.downloaded = source["downloaded"];
	        this.total = source["total"];
	        this.speed = source["speed"];
	        this.startedAt = source["startedAt"];
	        this.finishedAt = source["finishedAt"];
	    }
	}
	export class MediaFile {
	    id: string;
	    url: string;
	    name: string;
	    path: string;
	    size: number;
	    modified: number;
	    kind: string;
	    container: string;
	    title: string;
	    thumbnail: string;
	
	    static createFrom(source: any = {}) {
	        return new MediaFile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.url = source["url"];
	        this.name = source["name"];
	        this.path = source["path"];
	        this.size = source["size"];
	        this.modified = source["modified"];
	        this.kind = source["kind"];
	        this.container = source["container"];
	        this.title = source["title"];
	        this.thumbnail = source["thumbnail"];
	    }
	}
	export class StreamInfo {
	    id: string;
	    variant: string;
	    available: boolean;
	    itag: number;
	    kind: string;
	    mimeType: string;
	    container: string;
	    qualityLabel: string;
	    audioQuality: string;
	    bitrate: number;
	    fps: number;
	    width: number;
	    height: number;
	    size: number;
	
	    static createFrom(source: any = {}) {
	        return new StreamInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.variant = source["variant"];
	        this.available = source["available"];
	        this.itag = source["itag"];
	        this.kind = source["kind"];
	        this.mimeType = source["mimeType"];
	        this.container = source["container"];
	        this.qualityLabel = source["qualityLabel"];
	        this.audioQuality = source["audioQuality"];
	        this.bitrate = source["bitrate"];
	        this.fps = source["fps"];
	        this.width = source["width"];
	        this.height = source["height"];
	        this.size = source["size"];
	    }
	}
	export class VideoInfo {
	    id: string;
	    url: string;
	    title: string;
	    author: string;
	    durationSec: number;
	    views: number;
	    thumbnail: string;
	    streams: StreamInfo[];
	
	    static createFrom(source: any = {}) {
	        return new VideoInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.url = source["url"];
	        this.title = source["title"];
	        this.author = source["author"];
	        this.durationSec = source["durationSec"];
	        this.views = source["views"];
	        this.thumbnail = source["thumbnail"];
	        this.streams = this.convertValues(source["streams"], StreamInfo);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

