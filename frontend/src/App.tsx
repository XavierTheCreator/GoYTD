import {Badge, Box, Flex, Heading, Tabs, Text} from '@radix-ui/themes'
import {DownloadIcon} from '@radix-ui/react-icons'
import {useEffect, useMemo, useRef, useState} from 'react'
import {EventsOn} from '../wailsjs/runtime/runtime'
import {DefaultFolder, ListDownloads} from '../wailsjs/go/main/App'
import {main} from '../wailsjs/go/models'
import {useToast} from './toast'
import DownloadView from './DownloadView'
import DownloadsView from './DownloadsView'
import LibraryView from './LibraryView'

export type DownloadMap = Record<string, main.DownloadInfo>

const FOLDER_KEY = 'goytd.folder'
function readFolder(): string {
    try { return localStorage.getItem(FOLDER_KEY) ?? '' } catch { return '' }
}

export default function App() {
    const toast = useToast()
    const [tab, setTab] = useState('download')
    const [downloads, setDownloads] = useState<DownloadMap>({})
    const lastStatus = useRef<Record<string, string>>({})
    const [folder, setFolder] = useState(readFolder)
    const [playPath, setPlayPath] = useState<string | null>(null)
    const [libraryKey, setLibraryKey] = useState(0)

    useEffect(() => { if (!folder) DefaultFolder().then(setFolder) }, [])
    useEffect(() => {
        try { if (folder) localStorage.setItem(FOLDER_KEY, folder) } catch { /* ignore */ }
    }, [folder])

    const play = (path: string) => {
        setPlayPath(null)
        setTimeout(() => setPlayPath(path)) // re-trigger even for the same file
        setTab('library')
    }

    useEffect(() => {
        ListDownloads().then((list) =>
            setDownloads(Object.fromEntries(list.map((d) => [d.id, d]))))

        const offUpdate = EventsOn('download:update', (d: main.DownloadInfo) => {
            if (d.status === 'completed' && lastStatus.current[d.id] !== 'completed') {
                toast({
                    variant: 'success', title: 'Download complete', description: d.title,
                    action: {label: 'Play now', onClick: () => play(d.filePath)},
                })
                setLibraryKey((k) => k + 1)
            }
            lastStatus.current[d.id] = d.status
            setDownloads((prev) => ({...prev, [d.id]: d}))
        })
        const offError = EventsOn('download:error', (msg: string) =>
            toast({variant: 'error', title: 'Download failed', description: msg}))
        return () => { offUpdate(); offError() }
    }, [toast])

    const active = useMemo(
        () => Object.values(downloads).filter((d) => d.status === 'downloading' || d.status === 'queued').length,
        [downloads])

    return (
        <Flex direction="column" className="h-full">
            <Tabs.Root value={tab} onValueChange={setTab} className="flex h-full flex-col">
                <Flex align="center" gap="4" px="5" pt="3" className="border-b border-[var(--gray-a4)]" style={{'--wails-draggable': 'drag'} as React.CSSProperties}>
                    <Flex align="center" gap="2" pb="2">
                        <DownloadIcon width={20} height={20} className="text-[var(--accent-9)]"/>
                        <Heading size="4">GoYTD</Heading>
                    </Flex>
                    <Tabs.List className="shadow-none" style={{'--wails-draggable': 'no-drag'} as React.CSSProperties}>
                        <Tabs.Trigger value="download">Download</Tabs.Trigger>
                        <Tabs.Trigger value="downloads">
                            <Flex align="center" gap="2">
                                Downloads
                                {active > 0 && <Badge size="1" variant="solid" radius="full">{active}</Badge>}
                            </Flex>
                        </Tabs.Trigger>
                        <Tabs.Trigger value="library">Library</Tabs.Trigger>
                    </Tabs.List>
                </Flex>
                <Box className="min-h-0 flex-1 overflow-y-auto">
                    <Tabs.Content value="download" className="h-full">
                        <DownloadView folder={folder} setFolder={setFolder} onStarted={() => toast({
                            variant: 'info',
                            title: 'Download started',
                            action: {label: 'View in Downloads', onClick: () => setTab('downloads')},
                        })}/>
                    </Tabs.Content>
                    <Tabs.Content value="downloads" className="h-full">
                        <DownloadsView downloads={downloads} setDownloads={setDownloads} onPlay={play}/>
                    </Tabs.Content>
                    <Tabs.Content value="library" forceMount hidden={tab !== 'library'} className="h-full">
                        <LibraryView folder={folder} playPath={playPath} refreshKey={libraryKey} active={tab === 'library'}/>
                    </Tabs.Content>
                </Box>
            </Tabs.Root>
        </Flex>
    )
}
