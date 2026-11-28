import React from 'react'
import {createRoot} from 'react-dom/client'
import {Theme} from '@radix-ui/themes'
import './index.css'
import App from './App'
import {ToastProvider} from './toast'

createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <Theme appearance="dark" accentColor="red" grayColor="slate" radius="medium">
            <ToastProvider>
                <App/>
            </ToastProvider>
        </Theme>
    </React.StrictMode>
)
