export type CreationType = 'image' | 'video'
export type CreationStatus = 'processing' | 'succeeded' | 'failed' | string

export interface Creation {
  id: string
  type: CreationType
  status: CreationStatus
  prompt: string
  mediaUrl?: string
  error?: string
  createdAt?: string
  [key: string]: unknown
}

interface ApiCreation {
  id: string
  type: string
  status: string
  prompt: string
  mediaUrl?: string
  error?: string
  createdAt?: string
  [key: string]: unknown
}

interface CreationListResponse {
  creations: ApiCreation[]
  nextCursor?: string | null
}

export interface UserProfile {
  id?: string
  name?: string
  username?: string
  email?: string
  role?: string
  [key: string]: unknown
}

export interface AdminFailure {
  id: string
  type: string
  prompt: string
  error: string
  updatedAt: string
  user?: {
    email?: string
    username?: string
  }
}

export interface GenerateImageInput {
  prompt: string
  negativePrompt?: string
  style: string
  aspectRatio: string
  count: number
}

export interface GenerateVideoInput {
  prompt: string
  negativePrompt?: string
  style: string
  aspectRatio: string
  durationSeconds: number
}

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function normalizeCreation(creation: ApiCreation): Creation {
  const type = creation.type.toLowerCase()
  if (type !== 'image' && type !== 'video') {
    throw new ApiError(`The server returned an unsupported creation type: ${creation.type}.`, 502)
  }
  return {
    ...creation,
    type,
    status: creation.status.toLowerCase(),
  }
}

function normalizeProfile(profile: UserProfile): UserProfile {
  return {
    ...profile,
    name: profile.username || profile.name,
    role: profile.role?.toUpperCase(),
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('pixora_token')
  const headers = new Headers(init.headers)
  if (!(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let response: Response
  try {
    response = await fetch(`/api${path}`, { ...init, headers })
  } catch {
    throw new ApiError('Could not reach PIXORA. Check your connection and try again.', 0)
  }

  const raw = await response.text()
  let payload: unknown
  try {
    payload = raw ? JSON.parse(raw) : undefined
  } catch {
    payload = undefined
  }

  if (!response.ok) {
    const body = payload as { error?: string; message?: string } | undefined
    const message =
      body?.error ||
      body?.message ||
      (response.status === 401
        ? 'Your session has expired. Sign in again to continue.'
        : response.status === 404
          ? 'This PIXORA endpoint is not available yet. Check that the backend is running.'
          : response.status === 403
            ? 'Your account does not have access to this resource.'
            : `Request failed (${response.status}). Please try again.`)
    throw new ApiError(message, response.status)
  }

  return payload as T
}

export const api = {
  register: async (username: string, email: string, password: string) => {
    const response = await request<{ token: string; user?: UserProfile }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, email, password }),
    })
    return { ...response, user: response.user ? normalizeProfile(response.user) : undefined }
  },
  login: async (email: string, password: string) => {
    const response = await request<{ token: string; user?: UserProfile }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    return { ...response, user: response.user ? normalizeProfile(response.user) : undefined }
  },
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  profile: async () => normalizeProfile(await request<UserProfile>('/users/profile')),
  creations: async () => {
    const creations: Creation[] = []
    const seenCursors = new Set<string>()
    let cursor: string | undefined
    do {
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
      const response = await request<CreationListResponse>(`/creations${query}`)
      creations.push(...(response.creations ?? []).map(normalizeCreation))
      const nextCursor = response.nextCursor ? String(response.nextCursor) : undefined
      if (!nextCursor || seenCursors.has(nextCursor)) break
      seenCursors.add(nextCursor)
      cursor = nextCursor
    } while (cursor)
    return creations
  },
  generateImage: async (input: GenerateImageInput) => {
    const response = await request<{ creations: ApiCreation[] }>('/images/generate', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const creations = (response.creations ?? []).map(normalizeCreation)
    if (!creations.length) throw new ApiError('The server returned no image creations.', 502)
    return creations
  },
  generateVideo: async (input: GenerateVideoInput) =>
    normalizeCreation(await request<ApiCreation>('/videos/generate', {
      method: 'POST',
      body: JSON.stringify(input),
    })),
  imageToVideo: async (image: File, prompt: string, durationSeconds: number, aspectRatio: string) => {
    const body = new FormData()
    body.append('image', image)
    body.append('prompt', prompt)
    body.append('durationSeconds', String(durationSeconds))
    body.append('aspectRatio', aspectRatio)
    return normalizeCreation(await request<ApiCreation>('/image-to-video/generate', { method: 'POST', body }))
  },
  video: async (id: string) =>
    normalizeCreation(await request<ApiCreation>(`/videos/${encodeURIComponent(id)}`)),
  adminDashboard: () => request<unknown>('/admin/dashboard'),
  adminUsers: () => request<unknown>('/admin/users'),
  adminFailures: async () => {
    const response = await request<{ failures: AdminFailure[] }>('/admin/failures')
    return (response.failures ?? []).map((failure) => ({
      ...failure,
      type: failure.type.toLowerCase(),
    }))
  },
  deleteCreation: (id: string) =>
    request<void>(`/creations/${encodeURIComponent(id)}`, { method: 'DELETE' }),
}
