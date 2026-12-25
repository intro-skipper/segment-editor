import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, LogOut, Server, XCircle } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'

import { SettingsSection } from '../primitives/SettingsSection'
import { useApiStore } from '@/stores/api-store'
import { showNotification } from '@/lib/notifications'
import { ConnectionWizard } from '@/components/connection/ConnectionWizard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export function ServerConnectionSection() {
  const { t } = useTranslation()
  const [wizardOpen, setWizardOpen] = useState(false)

  const {
    serverAddress,
    validConnection,
    validAuth,
    serverVersion,
    username,
    clearAuth,
  } = useApiStore(
    useShallow((s: ReturnType<typeof useApiStore.getState>) => ({
      serverAddress: s.serverAddress,
      validConnection: s.validConnection,
      validAuth: s.validAuth,
      serverVersion: s.serverVersion,
      username: s.username,
      clearAuth: s.clearAuth,
    })),
  )

  const handleOpenWizard = () => setWizardOpen(true)

  const handleWizardComplete = () => {
    showNotification({
      type: 'positive',
      message: t('login.connect_success', 'Successfully connected to server'),
    })
  }

  const handleDisconnect = () => {
    clearAuth()
    showNotification({
      type: 'info',
      message: t('login.disconnected', 'Disconnected from server'),
    })
  }

  const isConnected = validConnection && validAuth

  return (
    <>
      <SettingsSection
        icon={Server}
        title={t('settings.server.title')}
        badge={
          validConnection ? (
            <Badge variant={validAuth ? 'success' : 'destructive'}>
              {validAuth ? (
                <CheckCircle aria-hidden />
              ) : (
                <XCircle aria-hidden />
              )}
              {serverVersion || t('settings.server.connected')}
            </Badge>
          ) : null
        }
      >
        {isConnected ? (
          <ConnectedState
            serverAddress={serverAddress}
            username={username}
            onChangeServer={handleOpenWizard}
            onDisconnect={handleDisconnect}
          />
        ) : (
          <DisconnectedState onConnect={handleOpenWizard} />
        )}
      </SettingsSection>

      <ConnectionWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        onComplete={handleWizardComplete}
      />
    </>
  )
}

interface ConnectedStateProps {
  serverAddress: string
  username: string | undefined
  onChangeServer: () => void
  onDisconnect: () => void
}

function ConnectedState({
  serverAddress,
  username,
  onChangeServer,
  onDisconnect,
}: ConnectedStateProps) {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-3">
      <div className="p-3 rounded-xl bg-muted/60">
        <p className="text-sm font-medium truncate">{serverAddress}</p>
        {username && (
          <p className="text-xs text-muted-foreground mbs-1 truncate">
            {t('settings.server.loggedInAs', { name: username })}
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={onChangeServer} className="flex-1">
          <Server className="size-4" aria-hidden />
          {t('settings.server.change')}
        </Button>
        <Button variant="destructive" onClick={onDisconnect}>
          <LogOut className="size-4" aria-hidden />
          {t('settings.server.disconnect')}
        </Button>
      </div>
    </div>
  )
}

interface DisconnectedStateProps {
  onConnect: () => void
}

function DisconnectedState({ onConnect }: DisconnectedStateProps) {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {t('login.not_connected', 'Not connected to any server')}
      </p>
      <Button variant="default" onClick={onConnect} className="w-full">
        <Server className="size-4" aria-hidden />
        {t('login.connect', 'Connect to Server')}
      </Button>
    </div>
  )
}
