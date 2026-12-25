/**
 * @vitest-environment jsdom
 */

import * as React from 'react'
import { asElement } from './helpers/dom'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'

import { ConnectionWizard } from '@/components/connection/ConnectionWizard'
import { RecommendedServerInfoScore } from '@/types/jellyfin'
import '@/i18n/config'

const discoverServersMock = vi.hoisted(() => vi.fn())
const authenticateMock = vi.hoisted(() => vi.fn())
const findBestServerMock = vi.hoisted(() => vi.fn())
const storeAuthResultMock = vi.hoisted(() => vi.fn())

vi.mock('@/services/jellyfin', () => ({
  storeAuthResult: storeAuthResultMock,
}))
vi.mock('@/services/jellyfin/auth', () => ({ authenticate: authenticateMock }))
vi.mock('@/services/jellyfin/discovery', () => ({
  discoverServers: discoverServersMock,
  findBestServer: findBestServerMock,
  getScoreDisplay: () => ({ label: 'Great', variant: 'success' as const }),
}))

interface HarnessProps {
  onComplete?: () => void
}

function ConnectionWizardHarness({ onComplete }: HarnessProps) {
  const [open, setOpen] = React.useState(true)

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Reopen wizard
      </button>
      <ConnectionWizard
        open={open}
        onOpenChange={setOpen}
        onComplete={onComplete}
      />
    </>
  )
}

function createServer(
  address: string,
  score: RecommendedServerInfoScore = RecommendedServerInfoScore.GREAT,
) {
  return {
    address,
    issues: [],
    responseTime: 100,
    score,
    systemInfo: {
      ServerName: address,
      Version: '10.9.0',
    },
  }
}

/**
 * Keeps the next exit animation running until the returned function is called;
 * jsdom has no animations, so Base UI would otherwise finish a close at once.
 */
function holdExitAnimation(): () => void {
  let finishExit = () => {}
  const finished = new Promise<void>((resolve) => {
    finishExit = resolve
  })
  Object.defineProperty(Element.prototype, 'getAnimations', {
    configurable: true,
    value: () => [{ finished, effect: { getTiming: () => ({}) } }],
  })
  onTestFinished(() => {
    Reflect.deleteProperty(Element.prototype, 'getAnimations')
  })
  return finishExit
}

function getInput(label: string): HTMLInputElement {
  const element = screen.getByLabelText(label)
  if (!(element instanceof HTMLInputElement)) {
    throw new TypeError(`Expected input for label: ${label}`)
  }
  return element
}

describe('ConnectionWizard TanStack Form migration', () => {
  afterEach(() => {
    cleanup()
  })

  beforeEach(() => {
    authenticateMock.mockReset()
    discoverServersMock.mockReset()
    findBestServerMock.mockReset()
    storeAuthResultMock.mockReset()
    findBestServerMock.mockImplementation(
      (servers: Array<ReturnType<typeof createServer>>) => servers[0] ?? null,
    )
  })
  it('exposes a named dialog and stable credential field metadata', async () => {
    const server = createServer('https://demo.local')
    discoverServersMock.mockResolvedValue({
      error: undefined,
      servers: [server],
    })

    render(<ConnectionWizardHarness />)

    const dialog = screen.getByRole('dialog', { name: 'Connect to Jellyfin' })
    const descriptionId = dialog.getAttribute('aria-describedby')
    expect(descriptionId).toBe('wizard-description')
    expect(document.getElementById(descriptionId!)?.textContent).toBe(
      'Connection wizard to set up your Jellyfin server',
    )

    const addressInput = getInput('Server Address')
    expect(addressInput.name).toBe('server-address')
    expect(addressInput.autocomplete).toBe('url')
    expect(addressInput.getAttribute('spellcheck')).toBe('false')

    fireEvent.change(addressInput, { target: { value: 'demo.local' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find Server' }))
    await screen.findByRole('heading', { name: 'Select Server' })

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Connecting to')

    const apiKeyInput = getInput('API Key')
    expect(apiKeyInput.name).toBe('api-key')
    expect(apiKeyInput.autocomplete).toBe('off')
    expect(apiKeyInput.getAttribute('spellcheck')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: 'Username' }))

    expect(getInput('Username').name).toBe('username')
    expect(getInput('Username').autocomplete).toBe('username')
    expect(getInput('Username').getAttribute('spellcheck')).toBe('false')
    expect(getInput('Password').name).toBe('password')
    expect(getInput('Password').autocomplete).toBe('current-password')
    expect(getInput('Password').getAttribute('spellcheck')).toBe('false')
  })

  it('blocks empty discovery submit and preserves the typed draft', async () => {
    render(<ConnectionWizardHarness />)

    const addressInput = screen.getByLabelText('Server Address')
    fireEvent.change(addressInput, { target: { value: '   ' } })
    fireEvent.keyDown(addressInput, { key: 'Enter' })

    await screen.findByText('Please enter a server address')

    expect(discoverServersMock).not.toHaveBeenCalled()
    expect(asElement(addressInput, HTMLInputElement).value).toBe('   ')
  })

  it('preserves the entered address and selected server when navigating back', async () => {
    const alpha = createServer('https://alpha.local')
    const beta = createServer(
      'https://beta.local',
      RecommendedServerInfoScore.GOOD,
    )
    discoverServersMock.mockResolvedValue({
      error: undefined,
      servers: [alpha, beta],
    })

    render(<ConnectionWizardHarness />)

    const addressInput = screen.getByLabelText('Server Address')
    fireEvent.change(addressInput, { target: { value: 'demo.local' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find Server' }))

    await screen.findByRole('heading', { name: 'Select Server' })

    const betaButton = screen.getByRole('button', {
      name: /https:\/\/beta\.local/i,
    })
    fireEvent.click(betaButton)
    expect(betaButton.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Connecting to')
    expect(screen.getByText(beta.address)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await screen.findByRole('heading', { name: 'Select Server' })
    expect(
      screen
        .getByRole('button', { name: /https:\/\/beta\.local/i })
        .getAttribute('aria-pressed'),
    ).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await waitFor(() => {
      expect(getInput('Server Address').value).toBe('demo.local')
    })
  })

  it('preserves hidden auth drafts and submits only the active auth method', async () => {
    const server = createServer('https://demo.local')
    discoverServersMock.mockResolvedValue({
      error: undefined,
      servers: [server],
    })
    authenticateMock.mockResolvedValue({
      success: true,
      token: 'demo-token',
      userId: 'user-1',
    })

    render(<ConnectionWizardHarness />)

    fireEvent.change(screen.getByLabelText('Server Address'), {
      target: { value: 'demo.local' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find Server' }))
    await screen.findByRole('heading', { name: 'Select Server' })

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Connecting to')

    fireEvent.click(screen.getByRole('button', { name: 'Username' }))
    fireEvent.change(screen.getByLabelText('Username'), {
      target: { value: 'demo-user' },
    })
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'demo-pass' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'API Key' }))
    fireEvent.change(screen.getByLabelText('API Key'), {
      target: { value: 'demo-api-key' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Username' }))
    expect(getInput('Username').value).toBe('demo-user')
    expect(getInput('Password').value).toBe('demo-pass')

    fireEvent.click(screen.getByRole('button', { name: 'API Key' }))
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))

    await waitFor(() => {
      expect(authenticateMock).toHaveBeenCalledWith(
        server.address,
        { apiKey: 'demo-api-key', method: 'apiKey' },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      )
    })
    await screen.findByText('Connected!')
  })

  it('clears auth request errors when the active field changes', async () => {
    const server = createServer('https://demo.local')
    discoverServersMock.mockResolvedValue({
      error: undefined,
      servers: [server],
    })
    authenticateMock.mockResolvedValue({
      error: 'Invalid API key',
      success: false,
    })

    render(<ConnectionWizardHarness />)

    fireEvent.change(screen.getByLabelText('Server Address'), {
      target: { value: 'demo.local' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find Server' }))
    await screen.findByRole('heading', { name: 'Select Server' })

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Connecting to')

    fireEvent.change(screen.getByLabelText('API Key'), {
      target: { value: 'bad-key' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))

    await screen.findByText('Invalid API key')

    fireEvent.change(screen.getByLabelText('API Key'), {
      target: { value: 'better-key' },
    })

    await waitFor(() => {
      expect(screen.queryByText('Invalid API key')).toBeNull()
    })
  })

  it('waits until submit before showing auth field validation', async () => {
    const server = createServer('https://demo.local')
    discoverServersMock.mockResolvedValue({
      error: undefined,
      servers: [server],
    })

    render(<ConnectionWizardHarness />)

    fireEvent.change(screen.getByLabelText('Server Address'), {
      target: { value: 'demo.local' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find Server' }))
    await screen.findByRole('heading', { name: 'Select Server' })

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByText('Connecting to')

    fireEvent.change(screen.getByLabelText('API Key'), {
      target: { value: '   ' },
    })

    expect(screen.queryByText('API key is required')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))

    await screen.findByText('API key is required')
    expect(authenticateMock).not.toHaveBeenCalled()
  })

  it('aborts discovery and resets form state when the wizard closes', async () => {
    let capturedSignal: AbortSignal | undefined
    discoverServersMock.mockImplementation(
      (_address: string, options?: { signal?: AbortSignal }) => {
        capturedSignal = options?.signal
        return new Promise(() => {})
      },
    )

    render(<ConnectionWizardHarness />)

    fireEvent.change(screen.getByLabelText('Server Address'), {
      target: { value: 'demo.local' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find Server' }))

    await waitFor(() => {
      expect(discoverServersMock).toHaveBeenCalledTimes(1)
    })

    const finishExit = holdExitAnimation()

    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))

    // Aborted while the dialog is still animating out, so a late response cannot land.
    await waitFor(() => {
      expect(screen.getByRole('dialog').hasAttribute('data-closed')).toBe(true)
    })
    expect(capturedSignal?.aborted).toBe(true)
    finishExit()
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Reopen wizard' }))

    await waitFor(() => {
      expect(getInput('Server Address').value).toBe('')
    })
  })

  it('is usable again when reopened before a cancelled request finishes closing', async () => {
    discoverServersMock.mockImplementation(() => new Promise(() => {}))

    render(<ConnectionWizardHarness />)

    fireEvent.change(screen.getByLabelText('Server Address'), {
      target: { value: 'demo.local' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find Server' }))
    await waitFor(() => {
      expect(getInput('Server Address').disabled).toBe(true)
    })

    holdExitAnimation()
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    await waitFor(() => {
      expect(screen.getByRole('dialog').hasAttribute('data-closed')).toBe(true)
    })
    // Reopening interrupts the close, so the deferred reset never runs.
    fireEvent.click(screen.getByRole('button', { name: 'Reopen wizard' }))

    await waitFor(() => {
      expect(getInput('Server Address').disabled).toBe(false)
    })
  })
})
