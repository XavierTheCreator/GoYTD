import {Badge, Button, Card, Flex, IconButton, Progress, Text, Tooltip} from '@radix-ui/themes'
import {Cross2Icon, FileIcon, TrashIcon, DownloadIcon, PlayIcon} from '@radix-ui/react-icons'
import {Dispatch, SetStateAction, useMemo} from 'react'
import {CancelDownload, ClearFinished, RevealFile} from '../wailsjs/go/main/App'
import {main} from '../wailsjs/go/models'
import {useToast} from './toast'
import {errorMessage, formatBytes, formatDuration} from './lib/format'
import type {DownloadMap} from './App'

const statusColor: Record<string, 'gray' | 'blue' | 'green' | 'red' | 'amber'> = {
    queued: 'gray', downloading: 'blue', completed: 'green', failed: 'red', canceled: 'amber',
}

const isActive = (d: main.DownloadInfo) => d.status === 'queued' || d.status === 'downloading'

export default function DownloadsView({downloads, setDownloads, onPlay}: {
    downloads: DownloadMap
    setDownloads: Dispatch<SetStateAction<DownloadMap>>
    onPlay: (path: string) => void
}) {
    const toast = useToast()
    const list = useMemo(
        () => Object.values(downloads).sort((a, b) => b.startedAt - a.startedAt),
        [downloads])
    const finished = list.filter((d) => !isActive(d)).length

    async function cancel(id: string) {
        try { await CancelDownload(id) } catch (err) {
            toast({variant: 'error', title: "Couldn't cancel", description: errorMessage(err)})
        }
    }

    async function clear() {
        try {
            const rest = await ClearFinished()
            setDownloads(Object.fromEntries(rest.map((d) => [d.id, d])))
        } catch (err) {
            toast({variant: 'error', title: "Couldn't clear list", description: errorMessage(err)})
        }
    }

    if (list.length === 0) {
        return (
            <Flex direction="column" align="center" justify="center" gap="2" className="h-full opacity-70">
                <DownloadIcon width={36} height={36}/>
                <Text color="gray">No downloads yet.</Text>
            </Flex>
        )
    }

    return (
        <Flex direction="column" gap="3" p="5" className="mx-auto max-w-[900px]">
            <Flex justify="between" align="center">
                <Text size="2" color="gray">
                    {list.length - finished} active · {finished} finished
                </Text>
                <Button size="1" variant="soft" color="gray" onClick={clear} disabled={finished === 0}>
                    <TrashIcon/> Clear finished
                </Button>
            </Flex>
            {list.map((d) => <DownloadRow key={d.id} d={d} onCancel={() => cancel(d.id)} onPlay={() => onPlay(d.filePath)}/>)}
        </Flex>
    )
}

function DownloadRow({d, onCancel, onPlay}: {d: main.DownloadInfo; onCancel: () => void; onPlay: () => void}) {
    const pct = d.total > 0 ? Math.min(100, (d.downloaded / d.total) * 100) : 0
    const eta = d.speed > 0 && d.total > 0 ? (d.total - d.downloaded) / d.speed : NaN
    const active = isActive(d)

    return (
        <Card size="2">
            <Flex gap="3" align="center">
                {d.thumbnail
                    ? <img src={d.thumbnail} alt="" className="h-[54px] w-[96px] shrink-0 rounded object-cover"/>
                    : <div className="h-[54px] w-[96px] shrink-0 rounded bg-[var(--gray-a3)]"/>}
                <Flex direction="column" gap="1" className="min-w-0 flex-1">
                    <Flex gap="2" align="center" className="min-w-0">
                        <Text weight="medium" size="2" className="truncate">{d.title}</Text>
                        <Badge size="1" color={statusColor[d.status]} className="shrink-0 capitalize">{d.status}</Badge>
                    </Flex>
                    <Text size="1" color="gray" className="truncate">{d.quality}</Text>
                    {active && (
                        <>
                            <Progress value={d.status === 'queued' ? undefined : pct} size="1" mt="1"/>
                            <Flex justify="between">
                                <Text size="1" color="gray">
                                    {formatBytes(d.downloaded)} / {formatBytes(d.total)} · {pct.toFixed(0)}%
                                </Text>
                                <Text size="1" color="gray">
                                    {d.speed > 0 ? `${formatBytes(d.speed)}/s · ${formatDuration(eta)} left` : 'Starting…'}
                                </Text>
                            </Flex>
                        </>
                    )}
                    {d.status === 'completed' && (
                        <Text size="1" color="gray" className="truncate">{formatBytes(d.total)} · {d.filePath}</Text>
                    )}
                    {d.status === 'failed' && <Text size="1" color="red" className="line-clamp-2">{d.error}</Text>}
                </Flex>
                {active && (
                    <Tooltip content="Cancel">
                        <IconButton variant="soft" color="red" onClick={onCancel} aria-label="Cancel download">
                            <Cross2Icon/>
                        </IconButton>
                    </Tooltip>
                )}
                {d.status === 'completed' && (
                    <Tooltip content="Play">
                        <IconButton variant="soft" onClick={onPlay} aria-label="Play">
                            <PlayIcon/>
                        </IconButton>
                    </Tooltip>
                )}
                {d.status === 'completed' && (
                    <Tooltip content="Show in folder">
                        <IconButton variant="soft" color="gray" onClick={() => RevealFile(d.filePath)} aria-label="Show in folder">
                            <FileIcon/>
                        </IconButton>
                    </Tooltip>
                )}
            </Flex>
        </Card>
    )
}
