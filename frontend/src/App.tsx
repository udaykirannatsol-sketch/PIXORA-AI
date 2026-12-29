import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowRight,
  AudioLines,
  Check,
  ChevronDown,
  CircleHelp,
  Clapperboard,
  Command,
  Film,
  FolderHeart,
  Image as ImageIcon,
  ImagePlus,
  KeyRound,
  LoaderCircle,
  LogIn,
  LogOut,
  Menu,
  MoreHorizontal,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { AdminFailure, api, ApiError, Creation, UserProfile } from './api'

type Page = 'create' | 'gallery' | 'profile' | 'admin'
type Mode = 'image' | 'video' | 'both'
type AuthMode = 'login' | 'register'

interface AdminUser {
  id?: string | number
  username?: string
  email?: string
  role?: string
  createdAt?: string
}

const styles = ['Cinematic', 'Editorial', 'Dreamlike', 'Analog film', '3D render', 'Watercolor']
const ratios = ['1:1', '16:9', '9:16', '4:3']

function mergeCreations(current: Creation[], updates: Creation[]) {
  const updateIds = new Set(updates.map((creation) => creation.id))
  return [...updates, ...current.filter((creation) => !updateIds.has(creation.id))]
}

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

function friendlyDate(value?: string) {
  if (!value) return 'Just now'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Recently created'
    : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date)
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function readAdminUsers(value: unknown): AdminUser[] {
  if (Array.isArray(value)) return value as AdminUser[]
  const record = asRecord(value)
  if (Array.isArray(record?.users)) return record.users as AdminUser[]
  const data = asRecord(record?.data)
  return Array.isArray(data?.users) ? data.users as AdminUser[] : []
}

function readDashboardMetric(value: unknown, keys: string[]) {
  const root = asRecord(value)
  const source = asRecord(root?.stats) || asRecord(root?.counts) || root
  if (!source) return '—'
  for (const key of keys) {
    const metric = source[key]
    if (typeof metric === 'number' || typeof metric === 'string') return String(metric)
  }
  return '—'
}

function readProviderStatus(value: unknown) {
  const root = asRecord(value)
  const source = asRecord(root?.config) || root
  const status = source?.providerConfigured ?? source?.providersConfigured ?? source?.providerStatus ?? source?.providerConfigStatus
  if (typeof status === 'boolean') return status ? 'Configured' : 'Not configured'
  if (typeof status === 'string') return status
  const providerConfig = asRecord(source?.providerConfig) || asRecord(source?.providerConfiguration) || asRecord(source?.provider)
  if (typeof providerConfig?.configured === 'boolean') return providerConfig.configured ? 'Configured' : 'Not configured'
  if (typeof providerConfig?.status === 'string') return providerConfig.status
  const providers = source?.providers
  if (Array.isArray(providers)) return `${providers.length} provider${providers.length === 1 ? '' : 's'} reported`
  const providersRecord = asRecord(providers)
  if (providersRecord) {
    const configuredCount = Object.values(providersRecord).filter((provider) => {
      const providerRecord = asRecord(provider)
      return provider === true || providerRecord?.configured === true || providerRecord?.status === 'configured'
    }).length
    return `${configuredCount}/${Object.keys(providersRecord).length} configured`
  }
  return 'Not reported'
}

function App() {
  const [page, setPage] = useState<Page>('create')
  const [mode, setMode] = useState<Mode>('image')
  const [prompt, setPrompt] = useState('')
  const [negativePrompt, setNegativePrompt] = useState('')
  const [style, setStyle] = useState(styles[0])
  const [aspectRatio, setAspectRatio] = useState('1:1')
  const [count, setCount] = useState(1)
  const [duration, setDuration] = useState(5)
  const [creations, setCreations] = useState<Creation[]>([])
  const [result, setResult] = useState<Creation | null>(null)
  const [loading, setLoading] = useState(false)
  const [galleryLoading, setGalleryLoading] = useState(false)
  const [galleryError, setGalleryError] = useState('')
  const [error, setError] = useState('')
  const [token, setToken] = useState(() => localStorage.getItem('pixora_token'))
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [authMode, setAuthMode] = useState<AuthMode>('login')
  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [authNotice, setAuthNotice] = useState('')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [filePreview, setFilePreview] = useState('')
  const [downloadError, setDownloadError] = useState('')
  const [adminDashboard, setAdminDashboard] = useState<unknown>(null)
  const [adminUsers, setAdminUsers] = useState<AdminUser[]>([])
  const [adminFailures, setAdminFailures] = useState<AdminFailure[]>([])
  const [adminLoading, setAdminLoading] = useState(false)
  const [adminFailuresLoading, setAdminFailuresLoading] = useState(false)
  const [adminError, setAdminError] = useState('')
  const [adminUsersError, setAdminUsersError] = useState('')
  const [adminFailuresError, setAdminFailuresError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const loadCreations = useCallback(async () => {
    if (!token) {
      setCreations([])
      return
    }
    setGalleryLoading(true)
    setGalleryError('')
    try {
      setCreations(await api.creations())
    } catch (loadError) {
      setGalleryError(messageFrom(loadError))
    } finally {
      setGalleryLoading(false)
    }
  }, [token])

  const loadAdmin = useCallback(async () => {
    if (!token || profile?.role !== 'ADMIN') return
    setAdminLoading(true)
    setAdminFailuresLoading(true)
    setAdminError('')
    setAdminUsersError('')
    setAdminFailuresError('')
    const [dashboardResponse, usersResponse, failuresResponse] = await Promise.allSettled([
      api.adminDashboard(),
      api.adminUsers(),
      api.adminFailures(),
    ])
    if (dashboardResponse.status === 'fulfilled') {
      setAdminDashboard(dashboardResponse.value)
    } else {
      setAdminError(messageFrom(dashboardResponse.reason))
    }
    if (usersResponse.status === 'fulfilled') {
      setAdminUsers(readAdminUsers(usersResponse.value))
    } else {
      setAdminUsersError(messageFrom(usersResponse.reason))
    }
    if (failuresResponse.status === 'fulfilled') {
      setAdminFailures(failuresResponse.value)
    } else {
      setAdminFailuresError(messageFrom(failuresResponse.reason))
    }
    setAdminFailuresLoading(false)
    setAdminLoading(false)
  }, [token, profile?.role])

  useEffect(() => {
    if (!token) {
      setProfile(null)
      setCreations([])
      return
    }
    api.profile().then(setProfile).catch((profileError: unknown) => {
      if (profileError instanceof ApiError && profileError.status === 401) {
        localStorage.removeItem('pixora_token')
        setToken(null)
      }
    })
    void loadCreations()
  }, [token, loadCreations])

  useEffect(() => {
    if (page === 'admin' && profile?.role === 'ADMIN') void loadAdmin()
  }, [page, profile?.role, loadAdmin])

  useEffect(() => {
    if (!selectedFile) {
      setFilePreview('')
      return
    }
    const url = URL.createObjectURL(selectedFile)
    setFilePreview(url)
    return () => URL.revokeObjectURL(url)
  }, [selectedFile])

  useEffect(() => {
    if (!result || result.type !== 'video' || result.status !== 'processing') return

    let active = true
    let failures = 0
    let timer: number
    const poll = async () => {
      try {
        const updated = await api.video(result.id)
        if (!active) return
        failures = 0
        setResult((current) => current?.id === updated.id ? updated : current)
        setCreations((current) => mergeCreations(current, [updated]))
        if (updated.status === 'processing') {
          timer = window.setTimeout(poll, 2000)
        } else if (updated.status === 'failed') {
          setError(updated.error || 'Video generation failed. Try again or review your prompt.')
        }
      } catch (pollError) {
        if (!active) return
        failures += 1
        if (failures <= 3) {
          timer = window.setTimeout(poll, 3000)
        } else {
          setError(`Could not refresh this video: ${messageFrom(pollError)}`)
        }
      }
    }

    timer = window.setTimeout(poll, 1500)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [result?.id, result?.type, result?.status])

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file to animate.')
      event.target.value = ''
      return
    }
    setError('')
    setSelectedFile(file)
    setMode('video')
  }

  const setImageAsVideoSource = async (creation: Creation) => {
    if (!creation.mediaUrl) return
    setError('')
    try {
      const imageResponse = await fetch(creation.mediaUrl)
      if (!imageResponse.ok) throw new Error('Could not load this image. Try uploading it instead.')
      const blob = await imageResponse.blob()
      if (!blob.type.startsWith('image/')) throw new Error('This creation is not a usable image.')
      setSelectedFile(new File([blob], `pixora-${creation.id}.png`, { type: blob.type }))
      setPrompt(creation.prompt)
      setMode('video')
      setPage('create')
      setResult(creation)
    } catch (sourceError) {
      setError(`${messageFrom(sourceError)} Some remote images cannot be loaded from this browser.`)
      fileRef.current?.click()
    }
  }

  const showAuth = () => {
    setAuthMode('login')
    setAuthError('')
    setAuthNotice('')
    setAuthOpen(true)
  }

  const handleGenerate = async (event?: FormEvent) => {
    event?.preventDefault()
    setError('')
    if (!token) {
      showAuth()
      setAuthNotice('Sign in to create and save your generations.')
      return
    }
    if (!prompt.trim()) {
      setError('Add a prompt to tell PIXORA what to create.')
      return
    }
    setLoading(true)
    setResult(null)
    setDownloadError('')
    try {
      let created: Creation
      if (mode === 'image') {
        const batch = await api.generateImage({
          prompt: prompt.trim(),
          negativePrompt: negativePrompt.trim() || undefined,
          style,
          aspectRatio,
          count,
        })
        created = batch[0]
        setCreations((current) => mergeCreations(current, batch))
      } else if (mode === 'video') {
        created = selectedFile
          ? await api.imageToVideo(selectedFile, prompt.trim(), duration, aspectRatio)
          : await api.generateVideo({
              prompt: prompt.trim(),
              negativePrompt: negativePrompt.trim() || undefined,
              style,
              aspectRatio,
              durationSeconds: duration,
            })
      } else {
        const [imageResponse, videoResponse] = await Promise.allSettled([
          api.generateImage({
            prompt: prompt.trim(),
            negativePrompt: negativePrompt.trim() || undefined,
            style,
            aspectRatio,
            count,
          }),
          api.generateVideo({
            prompt: prompt.trim(),
            negativePrompt: negativePrompt.trim() || undefined,
            style,
            aspectRatio,
            durationSeconds: duration,
          }),
        ])
        const imageBatch = imageResponse.status === 'fulfilled' ? imageResponse.value : []
        const videoCreation = videoResponse.status === 'fulfilled' ? videoResponse.value : null
        const succeeded = [...imageBatch, ...(videoCreation ? [videoCreation] : [])]
        if (succeeded.length === 0) {
          const firstReason = imageResponse.status === 'rejected' ? imageResponse.reason : videoResponse.status === 'rejected' ? videoResponse.reason : undefined
          throw firstReason ?? new Error('Neither image nor video could be generated.')
        }
        created = imageBatch[0] ?? videoCreation!
        setCreations((current) => mergeCreations(current, succeeded))
        const imageFailed = imageResponse.status === 'rejected'
        const videoFailed = videoResponse.status === 'rejected'
        if (imageFailed || videoFailed) {
          const rejected = imageResponse.status === 'rejected' ? imageResponse.reason : videoResponse.status === 'rejected' ? videoResponse.reason : undefined
          setError(`One format could not be generated: ${messageFrom(rejected)}`)
        }
      }

      if (created.error || created.status === 'failed') {
        throw new Error(created.error || 'The provider could not complete this generation.')
      }
      setResult(created)
      void loadCreations()
    } catch (generationError) {
      setError(messageFrom(generationError))
    } finally {
      setLoading(false)
    }
  }

  const authenticate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAuthError('')
    setAuthBusy(true)
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') || '').trim()
    const email = String(form.get('email') || '').trim()
    const password = String(form.get('password') || '')
    try {
      const response =
        authMode === 'register'
          ? await api.register(name, email, password)
          : await api.login(email, password)
      if (!response.token) throw new Error('The server did not return a session token. Please try again.')
      localStorage.setItem('pixora_token', response.token)
      setToken(response.token)
      if (response.user) setProfile(response.user)
      setAuthOpen(false)
      setAuthNotice('')
    } catch (authFailure) {
      setAuthError(messageFrom(authFailure))
    } finally {
      setAuthBusy(false)
    }
  }

  const signOut = async () => {
    try {
      await api.logout()
    } catch {
      // Clear the local session even when the backend is temporarily unavailable.
    }
    localStorage.removeItem('pixora_token')
    setToken(null)
    setProfile(null)
    setPage('create')
  }

  const removeCreation = async (id: string) => {
    try {
      await api.deleteCreation(id)
      setCreations((items) => items.filter((item) => item.id !== id))
      if (result?.id === id) setResult(null)
    } catch (deleteError) {
      setGalleryError(messageFrom(deleteError))
    }
  }

  const downloadCreation = async (creation: Creation) => {
    if (!creation.mediaUrl) return
    setDownloadError('')
    try {
      const mediaUrl = new URL(creation.mediaUrl, window.location.origin)
      const sameOrigin = mediaUrl.origin === window.location.origin
      const headers = new Headers()
      const storedToken = localStorage.getItem('pixora_token')
      if (sameOrigin && storedToken) headers.set('Authorization', `Bearer ${storedToken}`)
      const response = await fetch(mediaUrl.href, {
        headers,
        credentials: sameOrigin ? 'same-origin' : 'omit',
      })
      if (!response.ok) throw new Error(`Media download failed (${response.status}).`)
      const blob = await response.blob()
      if (!blob.size) throw new Error('The media file was empty.')
      const objectUrl = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      const extension = creation.type === 'video' ? 'mp4' : 'png'
      anchor.href = objectUrl
      anchor.download = `pixora-${creation.id}.${extension}`
      anchor.hidden = true
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
    } catch {
      setDownloadError('This media host blocks direct browser downloads. Open the original file to save it from your browser.')
    }
  }

  const reusePrompt = (creation: Creation) => {
    setPrompt(creation.prompt)
    setMode(creation.type)
    if (creation.type === 'image') setSelectedFile(null)
    setPage('create')
    setError('')
  }

  const selectPage = (selected: Page) => {
    if (selected === 'admin' && profile?.role !== 'ADMIN') return
    setPage(selected)
    setMobileNavOpen(false)
    if (selected === 'gallery') void loadCreations()
    if (selected === 'profile' && !token) showAuth()
  }

  const navItems: { id: Page; label: string; icon: typeof Sparkles }[] = [
    { id: 'create', label: 'Create', icon: Sparkles },
    { id: 'gallery', label: 'My creations', icon: FolderHeart },
    { id: 'profile', label: 'Profile', icon: UserRound },
    ...(profile?.role === 'ADMIN' ? [{ id: 'admin' as const, label: 'Admin dashboard', icon: ShieldCheck }] : []),
  ]

  const renderCreation = (creation: Creation, compact = false) => (
    <article className={`creation-card${compact ? ' compact' : ''}`} key={creation.id}>
      <button className="creation-media" onClick={() => { setResult(creation); setPage('create') }} aria-label={`View ${creation.type}: ${creation.prompt}`}>
        {creation.mediaUrl ? (
          creation.type === 'video' ? (
            <video src={creation.mediaUrl} preload="metadata" muted />
          ) : (
            <img src={creation.mediaUrl} alt={creation.prompt} loading="lazy" />
          )
        ) : (
          <span className="creation-unavailable">
            {creation.status === 'failed' || creation.error ? <AlertCircle size={20} /> : <LoaderCircle size={20} className="spin" />}
            <span>            {creation.error || (creation.status === 'failed' ? 'Generation failed' : `Preview ${creation.status || 'processing'}`)}</span>
          </span>
        )}
        <span className={`type-tag ${creation.type}`}>{creation.type === 'image' ? <ImageIcon size={12} /> : <Film size={12} />}{creation.type}</span>
        <span className="creation-hover"><ArrowRight size={17} /></span>
      </button>
      <div className="creation-info">
        <p>{creation.prompt}</p>
        <span>{friendlyDate(creation.createdAt)}</span>
        <button className="icon-button remove-button" title="Delete creation" onClick={() => void removeCreation(creation.id)} aria-label="Delete creation">
          <Trash2 size={15} />
        </button>
      </div>
    </article>
  )

  return (
    <div className="app-shell">
      <aside className={`sidebar${mobileNavOpen ? ' mobile-open' : ''}`}>
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); selectPage('create') }}>
          <span className="brand-mark"><AudioLines size={20} strokeWidth={2.4} /></span>
          <span>PIXORA<span className="brand-ai"> AI</span></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="primary-nav" aria-label="Main navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button className={`nav-item${page === id ? ' active' : ''}`} key={id} onClick={() => selectPage(id)}>
              <Icon size={18} strokeWidth={1.9} />
              <span>{label}</span>
              {id === 'gallery' && creations.length > 0 && <span className="nav-count">{creations.length}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className={`provider-status${token ? ' connected' : ''}`}>
            <span className="status-led" />
            <div>
              <strong>{token ? 'Account connected' : 'Sign in to create'}</strong>
              <span>{token ? 'Provider status is managed securely' : 'Your keys stay on the server'}</span>
            </div>
            <ShieldCheck size={16} />
          </div>
          <div className="sidebar-footer">
            <span className="avatar">{profile?.name?.charAt(0).toUpperCase() || profile?.email?.charAt(0).toUpperCase() || 'P'}</span>
            <div className="user-meta">
              <strong>{profile?.name || (token ? 'Your workspace' : 'Guest creator')}</strong>
              <span>{profile?.email || (token ? 'Connected account' : 'PIXORA Studio')}</span>
            </div>
            {token ? (
              <button className="icon-button" title="Sign out" onClick={() => void signOut()} aria-label="Sign out"><LogOut size={16} /></button>
            ) : (
              <button className="icon-button" title="Sign in" onClick={showAuth} aria-label="Sign in"><LogIn size={16} /></button>
            )}
          </div>
        </div>
      </aside>

      {mobileNavOpen && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setMobileNavOpen(false)} />}

      <main className="main-shell">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMobileNavOpen((open) => !open)} aria-label="Toggle navigation"><Menu size={20} /></button>
          <div className="breadcrumbs"><span>Studio</span><span className="crumb-slash">/</span><strong>{page === 'create' ? 'Create' : page === 'gallery' ? 'My creations' : page === 'admin' ? 'Admin dashboard' : 'Profile'}</strong></div>
          <div className="topbar-right">
            <span className="server-note"><KeyRound size={13} /> Provider setup is server-side</span>
            {token ? (
              <button className="user-chip" onClick={() => selectPage('profile')}>
                <span className="tiny-avatar">{profile?.name?.charAt(0).toUpperCase() || 'P'}</span>
                <span>{profile?.name?.split(' ')[0] || 'Account'}</span>
                <ChevronDown size={14} />
              </button>
            ) : (
              <button className="top-signin" onClick={showAuth}>Sign in <ArrowRight size={14} /></button>
            )}
          </div>
        </header>

        <div className="page-content">
          {page === 'create' && (
            <motion.div className="create-layout" key="create" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
              <section className="creation-workspace">
                <div className="intro-row">
                  <div>
                    <div className="eyebrow"><span className="eyebrow-dot" /> YOUR CREATIVE SPACE</div>
                    <h1>Make something<br /><em>unforgettable.</em></h1>
                    <p className="intro-copy">A thought, a few words, and a little imagination.<br className="desktop-break" /> Start anywhere.</p>
                  </div>
                  <div className="intro-orbit" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><span><Sparkles size={25} /></span></div>
                </div>

                <form className="prompt-panel" onSubmit={handleGenerate}>
                  <div className="panel-topline">
                    <div className="panel-label"><Command size={15} /><span>THE PROMPT</span></div>
                    <span className="key-hint">Be as descriptive as you like</span>
                  </div>
                  <label className="sr-only" htmlFor="prompt">Describe what you want to create</label>
                  <textarea id="prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="A quiet little bookshop on the moon, warm light spilling through the windows..." rows={3} maxLength={2000} />
                  <div className="prompt-foot">
                    <span className="prompt-count">{prompt.length}/2,000</span>
                    <button className="prompt-clear" type="button" onClick={() => setPrompt('')} disabled={!prompt}>Clear prompt</button>
                  </div>

                  <div className="mode-row" role="tablist" aria-label="Generation type">
                    <button type="button" role="tab" aria-selected={mode === 'image'} className={`mode-option${mode === 'image' ? ' selected' : ''}`} onClick={() => { setMode('image'); setSelectedFile(null); if (fileRef.current) fileRef.current.value = ''; setError('') }}>
                      <ImageIcon size={17} /><span>Image</span>
                    </button>
                    <button type="button" role="tab" aria-selected={mode === 'video'} className={`mode-option${mode === 'video' ? ' selected' : ''}`} onClick={() => { setMode('video'); setError('') }}>
                      <Clapperboard size={17} /><span>Video</span>
                    </button>
                    <button type="button" role="tab" aria-selected={mode === 'both'} className={`mode-option both-option${mode === 'both' ? ' selected' : ''}`} onClick={() => { setMode('both'); setSelectedFile(null); if (fileRef.current) fileRef.current.value = ''; setError('') }}>
                      <Sparkles size={16} /><span>Generate both</span><span className="new-tag">DUAL</span>
                    </button>
                  </div>

                  {mode === 'video' && (
                    <div className="upload-row">
                      <input ref={fileRef} type="file" accept="image/*" onChange={handleFile} className="sr-only" aria-label="Choose an image to animate" />
                      {filePreview ? (
                        <div className="upload-preview"><img src={filePreview} alt="Image selected for animation" /><span>{selectedFile?.name}</span><button type="button" className="icon-button" aria-label="Remove image" onClick={() => { setSelectedFile(null); if (fileRef.current) fileRef.current.value = '' }}><X size={15} /></button></div>
                      ) : (
                        <button type="button" className="upload-control" onClick={() => fileRef.current?.click()}>
                          <span className="upload-icon"><ImagePlus size={18} /></span>
                          <span><strong>Animate a still image <span className="optional">(OPTIONAL)</span></strong><small>PNG, JPG, WebP · Without an image, create video from your prompt</small></span>
                          <span className="upload-action"><Upload size={15} /> Browse</span>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="settings-grid">
                    <label className="setting-field">
                      <span>ART DIRECTION</span>
                      <span className="select-wrap"><select value={style} onChange={(event) => setStyle(event.target.value)}>{styles.map((item) => <option key={item}>{item}</option>)}</select><ChevronDown size={14} /></span>
                    </label>
                    <label className="setting-field">
                      <span>ASPECT RATIO</span>
                      <span className="select-wrap"><select value={aspectRatio} onChange={(event) => setAspectRatio(event.target.value)}>{ratios.map((ratio) => <option key={ratio}>{ratio}</option>)}</select><ChevronDown size={14} /></span>
                    </label>
                    {mode === 'image' || mode === 'both' ? (
                      <label className="setting-field">
                        <span>VARIATIONS</span>
                        <span className="select-wrap"><select value={count} onChange={(event) => setCount(Number(event.target.value))}><option value={1}>1 variation</option><option value={2}>2 variations</option><option value={3}>3 variations</option><option value={4}>4 variations</option></select><ChevronDown size={14} /></span>
                      </label>
                    ) : (
                      <label className="setting-field">
                        <span>CLIP LENGTH</span>
                        <span className="select-wrap"><select value={duration} onChange={(event) => setDuration(Number(event.target.value))}><option value={3}>3 seconds</option><option value={5}>5 seconds</option><option value={8}>8 seconds</option><option value={10}>10 seconds</option></select><ChevronDown size={14} /></span>
                      </label>
                    )}
                  </div>
                  <label className="setting-field negative-field">
                    <span>AVOID IN YOUR RESULT <span className="optional">(OPTIONAL)</span></span>
                    <input value={negativePrompt} onChange={(event) => setNegativePrompt(event.target.value)} placeholder="e.g. blurry, oversaturated, text" maxLength={500} />
                  </label>

                  <div className="generate-row">
                    <span className="provider-caption"><KeyRound size={14} /> API keys stay server-side</span>
                    <button className="generate-button" type="submit" disabled={loading}>
                      {loading ? <><LoaderCircle className="spin" size={17} /> Creating…</> : <><Sparkles size={17} /> Generate {mode === 'both' ? 'both' : mode === 'video' ? 'video' : 'image'} <ArrowRight size={16} /></>}
                    </button>
                  </div>
                </form>

                <div className="workspace-help"><CircleHelp size={15} /><span>Generations use your server’s configured AI provider.</span><button type="button" onClick={() => { setError('Provider keys are configured by your server administrator. PIXORA never requests or stores provider secrets in your browser.') }}>How it works</button></div>

                {error && <div className="inline-alert" role="alert"><AlertCircle size={17} /><span>{error}</span><button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}><X size={15} /></button></div>}

                <section className="recent-section">
                  <div className="section-heading">
                    <div><h2>Recent creations</h2><p>A little momentum goes a long way.</p></div>
                    <button className="text-link" onClick={() => selectPage('gallery')}>View all <ArrowRight size={15} /></button>
                  </div>
                  {!token ? (
                    <div className="recent-empty">
                      <span className="empty-icon"><FolderHeart size={19} /></span>
                      <div><strong>Your gallery starts here</strong><span>Sign in to see and keep your creations.</span></div>
                      <button onClick={showAuth}>Sign in</button>
                    </div>
                  ) : galleryLoading && creations.length === 0 ? (
                    <div className="recent-loading"><LoaderCircle size={17} className="spin" /> Loading your creations…</div>
                  ) : galleryError && creations.length === 0 ? (
                    <div className="recent-empty error-empty"><AlertCircle size={18} /><span>{galleryError}</span><button onClick={() => void loadCreations()}>Retry</button></div>
                  ) : creations.length === 0 ? (
                    <div className="recent-empty"><span className="empty-icon"><Sparkles size={18} /></span><div><strong>No creations yet</strong><span>Your finished images and videos will show up here.</span></div></div>
                  ) : (
                    <div className="recent-grid">{creations.slice(0, 3).map((creation) => renderCreation(creation, true))}</div>
                  )}
                </section>
              </section>

              <aside className="result-column">
                <div className="result-topline"><span>CANVAS</span><button className="icon-button" title="Clear result" onClick={() => setResult(null)} disabled={!result}><MoreHorizontal size={18} /></button></div>
                <AnimatePresence mode="wait">
                  {loading ? (
                    <motion.div key="loading" className="result-stage loading-stage" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <div className="loading-rings"><span /><span /><Sparkles size={21} /></div>
                      <strong>Bringing your idea to life</strong>
                      <span>Working with your configured provider…</span>
                      <div className="loading-progress"><span /></div>
                      <small>Large generations can take a little while.</small>
                    </motion.div>
                  ) : result?.mediaUrl && result.status !== 'processing' ? (
                    <motion.div key={result.id} className="result-stage completed-stage" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                      {result.type === 'video' ? <video className="result-media" src={result.mediaUrl} controls playsInline /> : <img className="result-media" src={result.mediaUrl} alt={result.prompt} />}
                      <div className="result-overlay-top"><span className="complete-pill"><Check size={12} /> READY</span><span className="result-model">{result.type.toUpperCase()}</span></div>
                    </motion.div>
                  ) : result ? (
                    <motion.div key={result.id} className="result-stage processing-stage" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <div className="processing-icon">{result.status === 'failed' || result.error ? <AlertCircle size={22} /> : <LoaderCircle className="spin" size={22} />}</div>
                      <strong>{result.status === 'failed' || result.error ? 'Generation failed' : result.status === 'succeeded' ? 'Preview unavailable' : 'Your creation is processing'}</strong>
                      <span>{result.error || (result.status === 'succeeded' ? 'The server completed this creation but did not return a preview URL.' : `Status: ${result.status || 'processing'}.` )}</span>
                      <button className="secondary-button" onClick={() => void loadCreations()}><RefreshCw size={15} /> Refresh gallery</button>
                    </motion.div>
                  ) : (
                    <motion.div key="empty" className="result-stage empty-stage" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                      <div className="empty-art" aria-hidden="true">
                        <div className="art-halo" /><div className="art-frame"><div className="art-sun" /><div className="art-landscape" /><div className="art-sparkle"><Sparkles size={18} /></div></div>
                        <div className="art-orbit-dot" />
                      </div>
                      <div className="empty-stage-copy"><span>YOUR NEXT IDEA, VISUALIZED</span><h3>A blank canvas<br />is full of possibility.</h3><p>Your result will appear here, ready to download or bring to life.</p></div>
                      <div className="canvas-footer"><span><span className="tiny-status" /> Awaiting your prompt</span><span>PIXORA STUDIO</span></div>
                    </motion.div>
                  )}
                </AnimatePresence>
                {result?.mediaUrl && (
                  <div className="result-actions">
                    <div className="result-prompt"><span>YOUR PROMPT</span><p>{result.prompt}</p></div>
                    <div className="action-buttons">
                      <button className="secondary-button" onClick={() => void downloadCreation(result)}><ArrowDownToLine size={15} /> Download</button>
                      {result.type === 'image' && <button className="secondary-button" onClick={() => void setImageAsVideoSource(result)}><Film size={15} /> Animate image</button>}
                      <button className="secondary-button" onClick={() => reusePrompt(result)}><RefreshCw size={15} /> Reuse prompt</button>
                    </div>
                    {downloadError && <div className="download-fallback" role="status"><span>{downloadError}</span><a href={result.mediaUrl} target="_blank" rel="noreferrer">Open original media <ArrowRight size={12} /></a></div>}
                    <p className="saved-note"><Check size={13} /> Saved to My creations</p>
                  </div>
                )}
                <div className="canvas-tip"><span className="tip-mark">✳</span><span><strong>Good things start with a detail.</strong> Add a mood, a light source, or a point of view.</span></div>
              </aside>
            </motion.div>
          )}

          {page === 'gallery' && (
            <motion.section className="gallery-page" key="gallery" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <div className="page-title-row">
                <div><div className="eyebrow"><span className="eyebrow-dot" /> YOUR LIBRARY</div><h1>My creations<span className="title-period">.</span></h1><p>Everything you’ve made, all in one place.</p></div>
                <button className="generate-button compact-generate" onClick={() => selectPage('create')}><Plus size={17} /> New creation</button>
              </div>
              {!token ? (
                <div className="gallery-state"><span className="empty-icon"><FolderHeart size={22} /></span><h2>Sign in to see your creations</h2><p>Your image and video gallery is linked to your account.</p><button className="generate-button" onClick={showAuth}>Sign in to PIXORA <ArrowRight size={16} /></button></div>
              ) : galleryLoading && creations.length === 0 ? (
                <div className="gallery-state"><LoaderCircle size={22} className="spin" /><p>Loading your library…</p></div>
              ) : galleryError && creations.length === 0 ? (
                <div className="gallery-state error-state"><AlertCircle size={22} /><h2>We couldn’t load your library</h2><p>{galleryError}</p><button className="secondary-button" onClick={() => void loadCreations()}><RefreshCw size={15} /> Try again</button></div>
              ) : creations.length === 0 ? (
                <div className="gallery-state"><div className="empty-art small-art"><div className="art-halo" /><div className="art-frame"><div className="art-sun" /><div className="art-landscape" /></div></div><h2>Nothing here just yet</h2><p>Your next favorite thing is one prompt away.</p><button className="generate-button" onClick={() => selectPage('create')}><Sparkles size={16} /> Create something</button></div>
              ) : (
                <>
                  <div className="gallery-toolbar"><span>{creations.length} {creations.length === 1 ? 'creation' : 'creations'}</span><button onClick={() => void loadCreations()}><RefreshCw size={14} /> Refresh</button></div>
                  <div className="gallery-grid">{creations.map((creation) => renderCreation(creation))}</div>
                </>
              )}
            </motion.section>
          )}

          {page === 'profile' && (
            <motion.section className="profile-page" key="profile" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <div className="page-title-row"><div><div className="eyebrow"><span className="eyebrow-dot" /> ACCOUNT</div><h1>Your profile<span className="title-period">.</span><p>Manage your PIXORA workspace.</p></h1></div></div>
              {!token ? (
                <div className="profile-card logged-out"><span className="profile-symbol"><UserRound size={23} /></span><div><h2>Welcome to PIXORA</h2><p>Sign in to access your profile and saved creations.</p></div><button className="generate-button" onClick={showAuth}>Sign in <ArrowRight size={15} /></button></div>
              ) : (
                <div className="profile-card">
                  <span className="profile-symbol"><UserRound size={23} /></span>
                  <div className="profile-details"><span>ACCOUNT DETAILS</span><h2>{profile?.name || 'PIXORA creator'}</h2><p>{profile?.email || 'Your profile is connected.'}{profile?.role ? ` · ${profile.role}` : ''}</p></div>
                  <div className="profile-divider" />
                  <div className="profile-security"><ShieldCheck size={18} /><div><strong>Provider keys stay private</strong><span>API credentials are configured securely on the server and never stored in this browser.</span></div></div>
                  <button className="secondary-button logout-action" onClick={() => void signOut()}><LogOut size={15} /> Sign out</button>
                </div>
              )}
              <div className="profile-note"><KeyRound size={16} /><span><strong>Need to configure a provider?</strong> Ask your PIXORA administrator to set up provider credentials in the backend environment.</span></div>
            </motion.section>
          )}

          {page === 'admin' && (
            <motion.section className="admin-page" key="admin" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <div className="page-title-row">
                <div>
                  <div className="eyebrow"><span className="eyebrow-dot" /> ADMINISTRATION</div>
                  <h1>Admin dashboard<span className="title-period">.</span></h1>
                  <p>Workspace overview and account access.</p>
                </div>
                <button className="secondary-button" onClick={() => void loadAdmin()} disabled={adminLoading}>
                  {adminLoading ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} Refresh
                </button>
              </div>

              {profile?.role !== 'ADMIN' ? (
                <div className="admin-state error-state">
                  <ShieldCheck size={23} />
                  <h2>Administrator access required</h2>
                  <p>This page is only available to accounts with the ADMIN role. If you believe this is incorrect, ask an administrator to review your account.</p>
                  <button className="secondary-button" onClick={() => selectPage('create')}><ArrowRight size={14} /> Return to studio</button>
                </div>
              ) : adminLoading && !adminDashboard ? (
                <div className="admin-state"><LoaderCircle size={22} className="spin" /><p>Loading administrator data…</p></div>
              ) : (
                <>
                  {adminError && <div className="inline-alert admin-alert" role="alert"><AlertCircle size={17} /><span>{adminError}</span><button className="secondary-button" onClick={() => void loadAdmin()}>Retry</button></div>}
                  <div className="admin-metrics">
                    <article className="admin-metric"><span className="metric-icon"><Users size={18} /></span><span className="metric-label">ACCOUNTS</span><strong>{readDashboardMetric(adminDashboard, ['totalUsers', 'userCount', 'usersCount', 'users']) === '—' && adminUsers.length ? adminUsers.length : readDashboardMetric(adminDashboard, ['totalUsers', 'userCount', 'usersCount', 'users'])}</strong></article>
                    <article className="admin-metric"><span className="metric-icon"><FolderHeart size={18} /></span><span className="metric-label">CREATIONS</span><strong>{readDashboardMetric(adminDashboard, ['creations', 'totalCreations', 'creationCount', 'creationsCount', 'totalGenerations'])}</strong></article>
                    <article className="admin-metric"><span className="metric-icon"><ImageIcon size={18} /></span><span className="metric-label">IMAGES</span><strong>{readDashboardMetric(adminDashboard, ['totalImages', 'imageCount', 'imagesCount', 'images'])}</strong></article>
                    <article className="admin-metric"><span className="metric-icon"><Film size={18} /></span><span className="metric-label">VIDEOS</span><strong>{readDashboardMetric(adminDashboard, ['totalVideos', 'videoCount', 'videosCount', 'videos'])}</strong></article>
                  </div>

                  <div className="admin-provider">
                    <span className="provider-icon"><KeyRound size={17} /></span>
                    <div><span>AI PROVIDER CONFIGURATION</span><strong>{readProviderStatus(adminDashboard)}</strong></div>
                    <p>Provider credentials remain server-side.</p>
                  </div>

                  <section className="admin-failures">
                    <div className="admin-section-heading">
                      <div><h2>Recent failed generations</h2><p>Latest provider and generation failures.</p></div>
                      <AlertCircle size={17} />
                    </div>
                    {adminFailuresLoading ? (
                      <div className="admin-list-state"><LoaderCircle size={16} className="spin" /><span>Loading recent failures…</span></div>
                    ) : adminFailuresError ? (
                      <div className="admin-list-state" role="alert"><AlertCircle size={17} /><span>{adminFailuresError}</span><button onClick={() => void loadAdmin()}>Retry</button></div>
                    ) : adminFailures.length === 0 ? (
                      <div className="admin-list-state"><ShieldCheck size={17} /><span>No failed generations reported in the latest results.</span></div>
                    ) : (
                      <ul className="failure-list">
                        {adminFailures.slice(0, 5).map((failure) => (
                          <li className="failure-item" key={failure.id}>
                            <span className={`failure-type ${failure.type}`}>{failure.type.toUpperCase()}</span>
                            <div className="failure-content">
                              <p className="failure-prompt">{failure.prompt || 'Prompt unavailable'}</p>
                              <p className="failure-message">{failure.error || 'No error details were provided.'}</p>
                              <span className="failure-owner">{failure.user?.username || failure.user?.email || 'Unknown user'}{failure.user?.username && failure.user.email ? ` · ${failure.user.email}` : ''}</span>
                            </div>
                            <time className="failure-date">{friendlyDate(failure.updatedAt)}</time>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section className="admin-users">
                    <div className="admin-section-heading"><div><h2>Accounts</h2><p>{adminUsers.length} {adminUsers.length === 1 ? 'account returned' : 'accounts returned'}</p></div><Users size={17} /></div>
                    {adminUsersError ? (
                      <div className="admin-list-state" role="alert"><AlertCircle size={17} /><span>{adminUsersError}</span><button onClick={() => void loadAdmin()}>Retry</button></div>
                    ) : adminUsers.length === 0 ? (
                      <div className="admin-list-state"><span>No account records were returned.</span></div>
                    ) : (
                      <div className="admin-table-wrap">
                        <table className="admin-table">
                          <thead><tr><th>Username</th><th>Email</th><th>Role</th><th>Joined</th></tr></thead>
                          <tbody>{adminUsers.map((user, index) => (
                            <tr key={user.id ?? user.email ?? `${user.username ?? 'user'}-${index}`}>
                              <td>{user.username || '—'}</td>
                              <td>{user.email || '—'}</td>
                              <td><span className="role-badge">{user.role || 'USER'}</span></td>
                              <td>{friendlyDate(user.createdAt)}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    )}
                  </section>
                  <p className="admin-security-note"><ShieldCheck size={14} /> This view is shown only for ADMIN profiles; API authorization is enforced by the server.</p>
                </>
              )}
            </motion.section>
          )}
        </div>

        <footer className="app-footer"><span>PIXORA AI <span className="footer-dot">·</span> CREATIVE STUDIO</span><span>Made for the ideas in your head.</span></footer>
      </main>

      <AnimatePresence>
        {authOpen && (
          <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) setAuthOpen(false) }}>
            <motion.section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title" initial={{ opacity: 0, y: 14, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.98 }}>
              <button className="icon-button modal-close" onClick={() => setAuthOpen(false)} aria-label="Close sign in"><X size={18} /></button>
              <span className="auth-mark"><AudioLines size={20} /></span>
              <div className="eyebrow"><span className="eyebrow-dot" /> PIXORA ACCOUNT</div>
              <h2 id="auth-title">{authMode === 'login' ? 'Pick up where inspiration left off.' : 'Make room for your next idea.'}</h2>
              <p className="auth-subcopy">{authMode === 'login' ? 'Sign in to create, save, and revisit your work.' : 'Create an account to start your creative workspace.'}</p>
              {authNotice && <div className="auth-notice"><ShieldCheck size={15} />{authNotice}</div>}
              <form onSubmit={(event) => void authenticate(event)} className="auth-form">
                {authMode === 'register' && <label>Your name<input name="name" placeholder="How should we call you?" autoComplete="name" required maxLength={100} /></label>}
                <label>Email address<input name="email" type="email" placeholder="you@example.com" autoComplete="email" required /></label>
                <label>Password<input name="password" type="password" placeholder="At least 8 characters" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} minLength={8} required /></label>
                {authError && <div className="auth-error" role="alert"><AlertCircle size={15} />{authError}</div>}
                <button className="generate-button auth-submit" type="submit" disabled={authBusy}>{authBusy ? <><LoaderCircle size={16} className="spin" /> One moment…</> : <>{authMode === 'login' ? 'Sign in' : 'Create account'} <ArrowRight size={16} /></>}</button>
              </form>
              <div className="auth-switch"><span>{authMode === 'login' ? 'New to PIXORA?' : 'Already have an account?'}</span><button onClick={() => { setAuthMode(authMode === 'login' ? 'register' : 'login'); setAuthError('') }}>{authMode === 'login' ? 'Create account' : 'Sign in'}</button></div>
              <div className="auth-privacy"><ShieldCheck size={13} /> Your AI provider keys are never requested here.</div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export default App
