import {Badge, Box, Button, Card, Flex, Heading, IconButton, Text, TextField, Tooltip} from '@radix-ui/themes'
import {
    FileIcon, MagnifyingGlassIcon, PlayIcon, ReloadIcon, SpeakerLoudIcon, VideoIcon,
} from '@radix-ui/react-icons'
import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {ListLibrary, RevealFile} from '../wailsjs/go/main/App'
import {main} from '../wailsjs/go/models'
import {useToast} from './toast'
import {errorMessage, formatBytes} from './lib/format'

export default function LibraryView({folder, playPath, refreshKey, active}: {
    folder: string
    playPath: string | null // set when "Play" is pressed elsewhere
    refreshKey: number      // bumps when a download completes
    active: boolean
}) {
    const toast = useToast()
    const [files, setFiles] = useState<main.MediaFile[]>([])
    const [current, setCurrent] = useState<main.MediaFile | null>(null)
    const [query, setQuery] = useState('')
    const [loading, setLoading] = useState(false)
    const player = useRef<HTMLVideoElement>(null)

    const load = useCallback(async () => {
        setLoading(true)
        try {
            const list = await ListLibrary(folder)
            setFiles(list)
            return list
        } catch (err) {
            toast({variant: 'error', title: "Couldn't read library", description: errorMessage(err)})
            return []
        } finally {
            setLoading(false)
        }
    }, [folder, toast])

    useEffect(() => { if (active) load() }, [active, load, refreshKey])

    // Jump to a file requested from the Downloads tab.
    useEffect(() => {
        if (!playPath) return
        load().then((list) => {
            const f = list.find((x) => x.path === playPath)
            if (f) setCurrent(f)
            else toast({variant: 'error', title: 'File not found', description: playPath})
        })
    }, [playPath])

    // Pause playback when leaving the tab.
    useEffect(() => { if (!active) player.current?.pause() }, [active])

    const shown = useMemo(() => {
        const q = query.trim().toLowerCase()
        return q ? files.filter((f) => (f.title || f.name).toLowerCase().includes(q)) : files
    }, [files, query])

    return (
        <Flex direction="column" gap="4" p="5" className="mx-auto max-w-[1000px]">
            {current ? (
                <Card size="1" className="p-0">
                    <Box className="overflow-hidden rounded-[var(--radius-3)] bg-black">
                        {current.kind === 'audio' && current.thumbnail && (
                            <img src={current.thumbnail} alt="" className="mx-auto max-h-[320px] object-contain"/>
                        )}
                        <video
                            key={current.id}
                            ref={player}
                            src={current.url}
                            controls
                            autoPlay
                            className={current.kind === 'audio' ? 'block h-12 w-full' : 'block max-h-[60vh] w-full bg-black'}
                            onError={() => toast({
                                variant: 'error',
                                title: "Can't play this file",
                                description: `${current.name} uses a format the built-in player doesn't support (${current.container}). Try an MP4/M4A stream.`,
                            })}
                        />
                    </Box>
                    <Flex justify="between" align="center" gap="3" p="3">
                        <Box className="min-w-0">
                            <Heading size="3" className="truncate">{current.title || current.name}</Heading>
                            <Text size="1" color="gray" className="truncate">{current.name}</Text>
                        </Box>
                        <Tooltip content="Show in folder">
                            <IconButton variant="soft" color="gray" onClick={() => RevealFile(current.path)} aria-label="Show in folder">
                                <FileIcon/>
                            </IconButton>
                        </Tooltip>
                    </Flex>
                </Card>
            ) : (
                <Card size="3">
                    <Flex direction="column" align="center" gap="2" py="6" className="opacity-70">
                        <PlayIcon width={32} height={32}/>
                        <Text color="gray">Pick a video below to play it here.</Text>
                    </Flex>
                </Card>
            )}

            <Flex gap="2" align="center">
                <TextField.Root className="flex-1" placeholder="Search library…" value={query} onChange={(e) => setQuery(e.target.value)}>
                    <TextField.Slot><MagnifyingGlassIcon/></TextField.Slot>
                </TextField.Root>
                <Button variant="soft" color="gray" onClick={load} disabled={loading}>
                    <ReloadIcon/> Refresh
                </Button>
            </Flex>
            <Text size="1" color="gray" className="-mt-2 truncate">
                {files.length} files · finished downloads and media in {folder || 'your download folder'}
            </Text>

            <Flex direction="column" gap="2">
                {shown.map((f) => (
                    <Card
                        key={f.id} size="1" asChild
                        className={`cursor-pointer ${current?.id === f.id ? 'outline outline-2 outline-[var(--accent-8)]' : ''}`}
                    >
                        <button onClick={() => setCurrent(f)} className="text-left">
                            <Flex gap="3" align="center">
                                {f.thumbnail
                                    ? <img src={f.thumbnail} alt="" className="h-[45px] w-[80px] shrink-0 rounded object-cover"/>
                                    : <Flex align="center" justify="center" className="h-[45px] w-[80px] shrink-0 rounded bg-[var(--gray-a3)]">
                                        {f.kind === 'audio' ? <SpeakerLoudIcon/> : <VideoIcon/>}
                                    </Flex>}
                                <Box className="min-w-0 flex-1">
                                    <Text as="div" size="2" weight="medium" className="truncate">{f.title || f.name}</Text>
                                    <Text as="div" size="1" color="gray">
                                        {formatBytes(f.size)} · {new Date(f.modified).toLocaleString()}
                                    </Text>
                                </Box>
                                <Badge color={f.kind === 'audio' ? 'purple' : 'blue'}>{f.container}</Badge>
                                {current?.id === f.id && <Badge variant="solid">Playing</Badge>}
                            </Flex>
                        </button>
                    </Card>
                ))}
                {shown.length === 0 && !loading && (
                    <Text color="gray" size="2" align="center" className="py-6">
                        {files.length ? 'No files match your search.' : 'No videos yet. Finished downloads will show up here.'}
                    </Text>
                )}
            </Flex>
        </Flex>
    )
}
