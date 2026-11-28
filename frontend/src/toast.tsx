import * as RT from '@radix-ui/react-toast'
import {Cross2Icon, CheckCircledIcon, ExclamationTriangleIcon, InfoCircledIcon} from '@radix-ui/react-icons'
import {IconButton, Text} from '@radix-ui/themes'
import {createContext, ReactNode, useCallback, useContext, useState} from 'react'

type Variant = 'error' | 'success' | 'info'
type ToastItem = {
    id: number
    title: string
    description?: string
    variant: Variant
    action?: {label: string; onClick: () => void}
}
type PushToast = (t: Omit<ToastItem, 'id' | 'variant'> & {variant?: Variant}) => void

const Ctx = createContext<PushToast>(() => {})
export const useToast = () => useContext(Ctx)

const icons = {
    error: <ExclamationTriangleIcon className="text-[var(--red-11)] shrink-0 mt-0.5" width={18} height={18}/>,
    success: <CheckCircledIcon className="text-[var(--green-11)] shrink-0 mt-0.5" width={18} height={18}/>,
    info: <InfoCircledIcon className="text-[var(--blue-11)] shrink-0 mt-0.5" width={18} height={18}/>,
}

let nextId = 1

export function ToastProvider({children}: {children: ReactNode}) {
    const [toasts, setToasts] = useState<ToastItem[]>([])
    const push = useCallback<PushToast>((t) => {
        setToasts((ts) => [...ts, {...t, variant: t.variant ?? 'info', id: nextId++}].slice(-5))
    }, [])
    const remove = (id: number) => setToasts((ts) => ts.filter((t) => t.id !== id))

    return (
        <Ctx.Provider value={push}>
            <RT.Provider swipeDirection="right" duration={5000}>
                {children}
                {toasts.map((t) => (
                    <RT.Root
                        key={t.id}
                        duration={t.variant === 'error' ? 8000 : 4000}
                        onOpenChange={(open) => !open && remove(t.id)}
                        className={[
                            'flex items-start gap-3 rounded-lg border p-3 pr-2 shadow-xl',
                            'bg-[var(--color-panel-solid)] border-[var(--gray-a5)]',
                            t.variant === 'error' ? 'border-l-4 border-l-[var(--red-9)]' : '',
                            'data-[state=open]:animate-[toast-in_150ms_ease-out]',
                            'data-[state=closed]:animate-[toast-out_120ms_ease-in]',
                            'data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)]',
                            'data-[swipe=end]:animate-[toast-out_120ms_ease-in]',
                        ].join(' ')}
                    >
                        {icons[t.variant]}
                        <div className="flex-1 min-w-0">
                            <RT.Title asChild><Text as="div" size="2" weight="bold">{t.title}</Text></RT.Title>
                            {t.description && (
                                <RT.Description asChild>
                                    <Text as="div" size="1" color="gray" className="break-words">{t.description}</Text>
                                </RT.Description>
                            )}
                            {t.action && (
                                <RT.Action altText={t.action.label} asChild>
                                    <button
                                        className="mt-1 text-xs font-medium text-[var(--accent-11)] hover:underline"
                                        onClick={t.action.onClick}
                                    >
                                        {t.action.label}
                                    </button>
                                </RT.Action>
                            )}
                        </div>
                        <RT.Close asChild>
                            <IconButton size="1" variant="ghost" color="gray" aria-label="Dismiss"><Cross2Icon/></IconButton>
                        </RT.Close>
                    </RT.Root>
                ))}
                <RT.Viewport className="fixed bottom-0 right-0 z-[1000] m-0 flex w-[380px] max-w-[100vw] list-none flex-col gap-2 p-4 outline-none"/>
            </RT.Provider>
        </Ctx.Provider>
    )
}
