import {
    Badge, Box, Button, Callout, Card, Flex, Heading, IconButton, Inset, Radio,
    SegmentedControl, Spinner, Table, Text, TextField, Tooltip,
} from '@radix-ui/themes'
import {
    DownloadIcon, InfoCircledIcon, MagnifyingGlassIcon, ReloadIcon, ArchiveIcon, Link2Icon,
} from '@radix-ui/react-icons'
import {FormEvent, useMemo, useState} from 'react'
import {ChooseFolder, GetVideoInfo, StartDownload} from '../wailsjs/go/main/App'
import {main} from '../wailsjs/go/models'
import {useToast} from './toast'
import {errorMessage, formatBytes, formatDuration, formatViews} from './lib/format'

type Filter = 'all' | 'muxed' | 'video' | 'audio'

const kindLabel: Record<string, string> = {muxed: 'Video + Audio', video: 'Video only', audio: 'Audio only'}
const kindColor: Record<string, 'green' | 'blue' | 'purple'> = {muxed: 'green', video: 'blue', audio: 'purple'}

export default function DownloadView({folder, setFolder, onStarted}: {
    folder: string
    setFolder: (f: string) => void
    onStarted: () => void
}) {
    const toast = useToast()
    const [url, setUrl] = useState('')
    const [loading, setLoading] = useState(false)
    const [starting, setStarting] = useState(false)
    const [info, setInfo] = useState<main.VideoInfo | null>(null)
    const [filter, setFilter] = useState<Filter>('all')
    const [streamId, setStreamId] = useState<string | null>(null)


    const streams = useMemo(
        () => (info?.streams ?? []).filter((s) => filter === 'all' || s.kind === filter),
        [info, filter])

    async function fetchInfo(e?: FormEvent) {
        e?.preventDefault()
        if (!url.trim()) {
            toast({variant: 'error', title: 'Missing URL', description: 'Please enter a YouTube URL.'})
            return
        }
        setLoading(true)
        try {
            const v = await GetVideoInfo(url)
            setInfo(v)
            const best = v.streams.find((s) => s.available && s.kind === 'muxed')
                ?? v.streams.find((s) => s.available)
            setStreamId(best?.id ?? null)
            if (!best) {
                toast({variant: 'error', title: 'No downloadable streams',
                    description: 'YouTube is refusing every stream for this video right now.'})
            }
            setFilter('all')
        } catch (err) {
            setInfo(null)
            toast({variant: 'error', title: "Couldn't fetch video", description: errorMessage(err)})
        } finally {
            setLoading(false)
        }
    }

    async function browse() {
        try {
            const dir = await ChooseFolder(folder)
            if (dir) setFolder(dir)
        } catch (err) {
            toast({variant: 'error', title: "Couldn't open folder picker", description: errorMessage(err)})
        }
    }

    async function start() {
        if (!info || streamId == null) return
        setStarting(true)
        try {
            await StartDownload(info.id, streamId, folder)
            onStarted()
        } catch (err) {
            toast({variant: 'error', title: "Couldn't start download", description: errorMessage(err)})
        } finally {
            setStarting(false)
        }
    }

    const selected = info?.streams.find((s) => s.id === streamId)
    const blockedCount = info?.streams.filter((s) => !s.available).length ?? 0

    return (
        <Flex direction="column" gap="4" p="5" className="mx-auto max-w-[900px]">
            <form onSubmit={fetchInfo}>
                <Flex direction="column" gap="3">
                    <Flex gap="2">
                        <TextField.Root
                            className="flex-1" size="3" placeholder="Paste a YouTube URL…"
                            value={url} onChange={(e) => setUrl(e.target.value)} autoFocus
                        >
                            <TextField.Slot><Link2Icon/></TextField.Slot>
                        </TextField.Root>
                        <Button size="3" type="submit" disabled={loading}>
                            {loading ? <Spinner/> : <MagnifyingGlassIcon/>} Fetch
                        </Button>
                    </Flex>
                    <Flex gap="2" align="center">
                        <TextField.Root className="flex-1" size="2" value={folder} readOnly placeholder="Download folder">
                            <TextField.Slot><ArchiveIcon/></TextField.Slot>
                        </TextField.Root>
                        <Button size="2" type="button" variant="soft" color="gray" onClick={browse}>Browse…</Button>
                    </Flex>
                </Flex>
            </form>

            {!info && !loading && (
                <Flex direction="column" align="center" justify="center" gap="2" py="9" className="opacity-70">
                    <DownloadIcon width={36} height={36}/>
                    <Text color="gray">Paste a link and press Fetch to see the available streams.</Text>
                </Flex>
            )}
            {loading && !info && (
                <Flex justify="center" py="9"><Spinner size="3"/></Flex>
            )}

            {info && (
                <>
                    <Card size="2">
                        <Flex gap="4">
                            {info.thumbnail && (
                                <Inset side="left" clip="padding-box" className="w-[220px] shrink-0">
                                    <img src={info.thumbnail} alt="" className="h-full w-full object-cover"/>
                                </Inset>
                            )}
                            <Flex direction="column" gap="1" className="min-w-0 py-1">
                                <Heading size="4" className="line-clamp-2">{info.title}</Heading>
                                <Text color="gray" size="2">{info.author}</Text>
                                <Flex gap="2" mt="2" wrap="wrap">
                                    <Badge color="gray">{formatDuration(info.durationSec)}</Badge>
                                    {info.views > 0 && <Badge color="gray">{formatViews(info.views)}</Badge>}
                                    <Badge color="gray">{info.streams.length} streams</Badge>
                                </Flex>
                            </Flex>
                            <Box className="ml-auto">
                                <Tooltip content="Refresh">
                                    <IconButton variant="ghost" color="gray" onClick={() => fetchInfo()} disabled={loading}>
                                        {loading ? <Spinner/> : <ReloadIcon/>}
                                    </IconButton>
                                </Tooltip>
                            </Box>
                        </Flex>
                    </Card>

                    <Flex justify="between" align="center" gap="3" wrap="wrap">
                        <SegmentedControl.Root value={filter} onValueChange={(v) => setFilter(v as Filter)} size="1">
                            <SegmentedControl.Item value="all">All</SegmentedControl.Item>
                            <SegmentedControl.Item value="muxed">Video + Audio</SegmentedControl.Item>
                            <SegmentedControl.Item value="video">Video only</SegmentedControl.Item>
                            <SegmentedControl.Item value="audio">Audio only</SegmentedControl.Item>
                        </SegmentedControl.Root>
                        <Button size="3" onClick={start} disabled={!selected?.available || starting || !folder}>
                            {starting ? <Spinner/> : <DownloadIcon/>} Download
                        </Button>
                    </Flex>

                    {blockedCount > 0 && (
                        <Callout.Root size="1" color="gray">
                            <Callout.Icon><InfoCircledIcon/></Callout.Icon>
                            <Callout.Text>
                                YouTube is refusing {blockedCount} of these streams right now, so they're greyed out.
                            </Callout.Text>
                        </Callout.Root>
                    )}

                    {selected?.kind === 'video' && (
                        <Callout.Root size="1" color="amber">
                            <Callout.Icon><InfoCircledIcon/></Callout.Icon>
                            <Callout.Text>
                                This stream has no audio track. Pick a “Video + Audio” stream for a file with sound.
                            </Callout.Text>
                        </Callout.Root>
                    )}

                    <Card size="1" className="p-0">
                        <Table.Root size="1" variant="ghost">
                            <Table.Header>
                                <Table.Row>
                                    <Table.ColumnHeaderCell width="36px"/>
                                    <Table.ColumnHeaderCell>Quality</Table.ColumnHeaderCell>
                                    <Table.ColumnHeaderCell>Type</Table.ColumnHeaderCell>
                                    <Table.ColumnHeaderCell>Format</Table.ColumnHeaderCell>
                                    <Table.ColumnHeaderCell>Bitrate</Table.ColumnHeaderCell>
                                    <Table.ColumnHeaderCell justify="end">Size</Table.ColumnHeaderCell>
                                </Table.Row>
                            </Table.Header>
                            <Table.Body>
                                {streams.map((s) => (
                                    <Table.Row
                                        key={s.id} align="center"
                                        onClick={() => s.available && setStreamId(s.id)}
                                        className={[
                                            s.available ? 'cursor-pointer hover:bg-[var(--gray-a3)]' : 'cursor-not-allowed opacity-45',
                                            s.id === streamId ? 'bg-[var(--accent-a3)]' : '',
                                        ].join(' ')}
                                    >
                                        <Table.Cell>
                                            <Radio name="stream" value={s.id} checked={s.id === streamId}
                                                   disabled={!s.available}
                                                   onChange={() => setStreamId(s.id)}/>
                                        </Table.Cell>
                                        <Table.Cell>
                                            <Text weight="medium">
                                                {s.kind === 'audio'
                                                    ? s.audioQuality.replace('AUDIO_QUALITY_', '').toLowerCase()
                                                    : s.qualityLabel || `${s.height}p`}
                                            </Text>
                                            {s.fps > 30 && s.kind !== 'audio' && <Text color="gray" size="1"> {s.fps}fps</Text>}
                                            {s.variant && <Badge size="1" color="gray" ml="2">{s.variant}</Badge>}
                                        </Table.Cell>
                                        <Table.Cell>
                                            <Flex gap="1">
                                                <Badge color={kindColor[s.kind]}>{kindLabel[s.kind]}</Badge>
                                                {!s.available && (
                                                    <Tooltip content="YouTube returns 403 for this stream right now">
                                                        <Badge color="red" variant="outline">Blocked</Badge>
                                                    </Tooltip>
                                                )}
                                            </Flex>
                                        </Table.Cell>
                                        <Table.Cell><Text size="1" color="gray" className="font-mono">{s.container} · {codecOf(s.mimeType)}</Text></Table.Cell>
                                        <Table.Cell><Text size="1" color="gray">{s.bitrate ? `${Math.round(s.bitrate / 1000)} kbps` : '—'}</Text></Table.Cell>
                                        <Table.Cell justify="end"><Text size="1">{formatBytes(s.size)}</Text></Table.Cell>
                                    </Table.Row>
                                ))}
                                {streams.length === 0 && (
                                    <Table.Row>
                                        <Table.Cell colSpan={6}><Text color="gray" size="2">No streams of this type.</Text></Table.Cell>
                                    </Table.Row>
                                )}
                            </Table.Body>
                        </Table.Root>
                    </Card>
                </>
            )}
        </Flex>
    )
}

function codecOf(mime: string): string {
    const m = /codecs="([^"]+)"/.exec(mime)
    return m ? m[1].split(',')[0].split('.')[0] : mime.split(';')[0]
}
