import { useSettingsMenuBack } from '@/components/common/use-settings-back'
import { PageHeader } from '@/components/common/page-header'
import { useEscapeClose } from '@/hooks/useEscapeClose'
import { useEffect, useState, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useToast } from "@/components/ui/use-toast"
import { Plus, Trash, Edit2, X } from "lucide-react"
import { adminService, AdminUser, CreateUserData, UpdateUserData } from "@/services/admin"
import { getCurrentUserFromToken, getAuthConfig, requestEmailVerification } from "@/services/auth"
import { matchesSearch } from '@/lib/search-text'
import { formatBytes } from "@/services/workspace"

// Define form data interface
interface UserFormData {
  name: string;
  email: string;
  password: string;
  userType: 'user' | 'admin';
  status: 'active' | 'inactive' | 'pending' | 'deleted';
  storageQuota: string;
}

type PasswordPolicy = {
  minLength?: number;
  maxLength?: number;
  requireUppercase?: boolean;
  requireLowercase?: boolean;
  requireNumbers?: boolean;
  requireSpecialChars?: boolean;
}

export default function AdminUsersPage() {
  const backToSettings = useSettingsMenuBack()
  const currentUser = getCurrentUserFromToken()
  // Check if current user is admin
  const isCurrentUserAdmin = currentUser?.userType === 'admin'

  const [users, setUsers] = useState<AdminUser[]>([])
  // Non-admins never load anything: start settled with the access error instead
  // of flipping the state from an effect.
  const [isLoading, setIsLoading] = useState(isCurrentUserAdmin)
  const [error, setError] = useState<string | null>(
    isCurrentUserAdmin ? null : 'Access denied. Admin privileges required.'
  )
  const [isCreating, setIsCreating] = useState(false)
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [requireEmailVerification, setRequireEmailVerification] = useState<boolean>(false)
  const [passwordPolicy, setPasswordPolicy] = useState<PasswordPolicy | null>(null)
  const [filters, setFilters] = useState({
    status: '',
    userType: '',
    search: ''
  })

  // Form data for creating/editing users
  const [formData, setFormData] = useState<UserFormData>({
    name: '',
    email: '',
    password: '',
    userType: 'user',
    status: 'active',
    storageQuota: ''
  })

  const { showToast } = useToast()

  useEffect(() => {
    if (!isCurrentUserAdmin) {
      return
    }
    // The user list itself is fetched by the effect below (which also re-runs
    // when the filters change); this one only loads the auth config to decide
    // on resend activation visibility.
    ;(async () => {
      try {
        const conf = await getAuthConfig()
        const req = !!conf?.strategies?.local?.requireEmailVerification
        setRequireEmailVerification(req)
        setPasswordPolicy(conf?.strategies?.local?.passwordPolicy || null)
      } catch (_) {
        setRequireEmailVerification(false)
        setPasswordPolicy(null)
      }
    })()
  }, [isCurrentUserAdmin])

  const validateUsername = (name: string) => {
    const username = name.trim().toLowerCase()
    if (username.length < 3 || username.length > 39) return 'Username must be 3-39 characters long'
    if (!/^[a-z0-9_-]+$/.test(username)) return 'Username can only contain lowercase letters, numbers, underscores, and hyphens'
    return null
  }

  const validatePassword = (password: string) => {
    const p = password || ''
    const policy = passwordPolicy || {}
    const minLength = policy.minLength ?? 12
    const maxLength = policy.maxLength ?? 128
    const unmet: string[] = []
    if (p.length < minLength) unmet.push(`at least ${minLength} characters`)
    if (p.length > maxLength) unmet.push(`no more than ${maxLength} characters`)
    if ((policy.requireUppercase ?? true) && !/[A-Z]/.test(p)) unmet.push('an uppercase letter')
    if ((policy.requireLowercase ?? true) && !/[a-z]/.test(p)) unmet.push('a lowercase letter')
    if ((policy.requireNumbers ?? true) && !/[0-9]/.test(p)) unmet.push('a number')
    if ((policy.requireSpecialChars ?? true) && !/[^A-Za-z0-9]/.test(p)) unmet.push('a special character')
    return unmet.length ? `Password must contain ${unmet.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : null
  }

  const passwordHint = () => {
    const policy = passwordPolicy || {}
    const parts = []
    const minLength = policy.minLength ?? 12
    parts.push(`${minLength}+ chars`)
    if (policy.requireUppercase ?? true) parts.push('uppercase')
    if (policy.requireLowercase ?? true) parts.push('lowercase')
    if (policy.requireNumbers ?? true) parts.push('number')
    if (policy.requireSpecialChars ?? true) parts.push('special')
    return parts.join(', ')
  }
  const formatDate = (value?: string) => {
    if (!value) return '-'
    const d = new Date(value)
    return isNaN(d.getTime()) ? '-' : d.toLocaleString()
  }

  const formatStorage = (storage: AdminUser['storage']) => {
    if (!storage?.limit) return 'No limit'
    const used = storage.used === null ? 'not measured' : formatBytes(storage.used)
    return `${used} of ${formatBytes(storage.limit)}`
  }

  const handleResendActivation = async (email: string) => {
    try {
      await requestEmailVerification(email)
      showToast({ title: 'Verification email', description: 'If the account exists, a verification email was sent.' })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to send verification email'
      showToast({ title: 'Error', description: message, variant: 'destructive' })
    }
  }

  const fetchUsers = useCallback(async () => {
    try {
      setIsLoading(true)
      const { status, userType } = filters
      const fetchedUsers = await adminService.users.listUsers({
        status: status || undefined,
        userType: userType || undefined
      })
      setUsers(fetchedUsers)
      setError(null)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch users'
      setError(message)
      showToast({
        title: 'Error',
        description: message,
        variant: 'destructive'
      })
    } finally {
      setIsLoading(false)
    }
  }, [filters, showToast])

  useEffect(() => {
    if (isCurrentUserAdmin) {
      const run = () => fetchUsers()
      void run()
    }
  }, [fetchUsers, isCurrentUserAdmin])

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.name.trim() || !formData.email.trim()) {
      showToast({
        title: 'Validation Error',
        description: 'Name and email are required',
        variant: 'destructive'
      })
      return
    }

    const usernameError = validateUsername(formData.name)
    if (usernameError) {
      showToast({ title: 'Validation Error', description: usernameError, variant: 'destructive' })
      return
    }

    if (!formData.password.trim()) {
      showToast({ title: 'Validation Error', description: 'Password is required', variant: 'destructive' })
      return
    }
    const passwordError = validatePassword(formData.password)
    if (passwordError) {
      showToast({ title: 'Validation Error', description: passwordError, variant: 'destructive' })
      return
    }

    setIsCreating(true)
    try {
      const userData: CreateUserData = {
        name: formData.name.trim().toLowerCase(),
        email: formData.email.trim(),
        userType: formData.userType,
        status: formData.status
      }

      // Only include password if provided
      if (formData.password.trim()) {
        userData.password = formData.password
      }

      await adminService.users.createUser(userData)

      // If verification is required and user is pending, trigger verification email
      if (requireEmailVerification && formData.status === 'pending') {
        try { await requestEmailVerification(formData.email.trim()) } catch { /* best-effort */ }
      }

      // Reset form
      setFormData({
        name: '',
        email: '',
        password: '',
        userType: 'user',
        status: requireEmailVerification ? 'pending' : 'active',
        storageQuota: ''
      })
      setIsModalOpen(false)

      await fetchUsers()
      showToast({
        title: 'Success',
        description: 'User created successfully'
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create user'
      showToast({
        title: 'Error',
        description: message,
        variant: 'destructive'
      })
    } finally {
      setIsCreating(false)
    }
  }

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingUser) return

    const usernameError = validateUsername(formData.name)
    if (usernameError) {
      showToast({ title: 'Validation Error', description: usernameError, variant: 'destructive' })
      return
    }
    if (formData.password.trim()) {
      const passwordError = validatePassword(formData.password)
      if (passwordError) {
        showToast({ title: 'Validation Error', description: passwordError, variant: 'destructive' })
        return
      }
    }

    setIsCreating(true)
    try {
      const userData: UpdateUserData = {
        name: formData.name.trim().toLowerCase(),
        email: formData.email.trim(),
        userType: formData.userType,
        status: formData.status,
        storageQuota: formData.storageQuota.trim()
      }

      // Only reset password if provided
      if (formData.password.trim()) {
        userData.password = formData.password
      }

      await adminService.users.updateUser(editingUser.id, userData)

      setEditingUser(null)
      setIsModalOpen(false)

      await fetchUsers()
      showToast({
        title: 'Success',
        description: 'User updated successfully'
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update user'
      showToast({
        title: 'Error',
        description: message,
        variant: 'destructive'
      })
    } finally {
      setIsCreating(false)
    }
  }

  const handleDeleteUser = async (userId: string, userName: string) => {
    if (!confirm(`Are you sure you want to delete user "${userName}"? This action cannot be undone.`)) {
      return
    }

    try {
      await adminService.users.deleteUser(userId)
      await fetchUsers()
      showToast({
        title: 'Success',
        description: 'User deleted successfully'
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to delete user'
      showToast({
        title: 'Error',
        description: message,
        variant: 'destructive'
      })
    }
  }

  const openCreateModal = () => {
    setEditingUser(null)
    setFormData({
      name: '',
      email: '',
      password: '',
      userType: 'user',
      status: requireEmailVerification ? 'pending' : 'active',
      storageQuota: ''
    })
    setIsModalOpen(true)
  }

  const openEditModal = (user: AdminUser) => {
    setEditingUser(user)
    setFormData({
      name: user.name,
      email: user.email,
      password: '', // Don't pre-fill password for security
      userType: user.userType,
      status: user.status,
      storageQuota: user.storageQuota
    })
    setIsModalOpen(true)
  }

  const closeModal = () => {
    setIsModalOpen(false)
    setEditingUser(null)
  }
  useEscapeClose(closeModal, isModalOpen)

  // Filter users based on search
  const filteredUsers = users.filter(user => matchesSearch(filters.search, user.name, user.email))

  if (!isCurrentUserAdmin) {
    return (
      <div className="text-center space-y-4">
        <div className="text-destructive">Access denied. Admin privileges required.</div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader onBack={backToSettings} title="User Management" description="Manage user accounts and permissions" />

      {/* Filters and Actions */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <Input
            placeholder="Search users..."
            value={filters.search}
            onChange={(e) => setFilters(prev => ({ ...prev, search: e.target.value }))}
            className="md:w-64"
          />
          <select
            value={filters.status}
            onChange={(e) => setFilters(prev => ({ ...prev, status: e.target.value }))}
            className="px-3 py-2 border border-border rounded-md"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="pending">Pending</option>
            <option value="deleted">Deleted</option>
          </select>
          <select
            value={filters.userType}
            onChange={(e) => setFilters(prev => ({ ...prev, userType: e.target.value }))}
            className="px-3 py-2 border border-border rounded-md"
          >
            <option value="">All Types</option>
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <Button onClick={openCreateModal}>
          <Plus className="mr-2 h-4 w-4" />
          Create User
        </Button>
      </div>

      {/* Users Table */}
      <div className="space-y-4">
        {isLoading && <p className="text-center text-muted-foreground">Loading users...</p>}

        {error && !users.length && (
          <div className="text-center text-destructive">
            <p>{error}</p>
          </div>
        )}

        {!isLoading && !error && filteredUsers.length === 0 && (
          <p className="text-center text-muted-foreground">No users found</p>
        )}

        {filteredUsers.length > 0 && (
          <div className="border rounded-md">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="bg-muted/50">
                    <th className="text-left p-3 font-medium">Name</th>
                    <th className="text-left p-3 font-medium">Email</th>
                    <th className="text-left p-3 font-medium">Type</th>
                    <th className="text-left p-3 font-medium">Status</th>
                    <th className="text-left p-3 font-medium">Storage</th>
                    <th className="text-left p-3 font-medium">Created</th>
                    <th className="text-left p-3 font-medium">Updated</th>
                    <th className="text-right p-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((user) => (
                    <tr key={user.id} className="border-t">
                      <td className="p-3 font-medium">{user.name}</td>
                      <td className="p-3">{user.email}</td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded-full text-xs ${
                          user.userType === 'admin'
                            ? 'bg-destructive-subtle text-destructive'
                            : 'bg-info-subtle text-info'
                        }`}>
                          {user.userType}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded-full text-xs ${
                          user.status === 'active'
                            ? 'bg-success-subtle text-success'
                            : user.status === 'inactive'
                            ? 'bg-warning-subtle text-warning'
                            : user.status === 'pending'
                            ? 'bg-info-subtle text-info'
                            : 'bg-destructive-subtle text-destructive'
                        }`}>
                          {user.status}
                        </span>
                      </td>
                      <td className="p-3 whitespace-nowrap">{formatStorage(user.storage)}</td>
                      <td className="p-3">{formatDate(user.createdAt)}</td>
                      <td className="p-3">{formatDate(user.updatedAt)}</td>
                      <td className="p-3 text-right space-x-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditModal(user)}
                        >
                          <Edit2 className="h-4 w-4" />
                        </Button>
                        {requireEmailVerification && user.status === 'pending' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleResendActivation(user.email)}
                            title="Resend activation email"
                          >
                            Resend activation
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDeleteUser(user.id, user.name)}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                          disabled={user.id === currentUser?.id}
                          title={user.id === currentUser?.id ? "Cannot delete your own account" : "Delete user"}
                        >
                          <Trash className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Create/Edit User Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-scrim flex items-center justify-center z-50">
          <div className="bg-card rounded-lg p-6 w-full max-w-md mx-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold">
                {editingUser ? 'Edit User' : 'Create New User'}
              </h3>
              <Button variant="ghost" size="sm" onClick={closeModal}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            <form onSubmit={editingUser ? handleUpdateUser : handleCreateUser} className="space-y-4">
              <div>
                <Label htmlFor="name">Username</Label>
                <Input
                  id="name"
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value.toLowerCase().replace(/\s+/g, '') }))}
                  placeholder="Enter username"
                  disabled={isCreating}
                  required
                />
                <p className="text-xs text-muted-foreground mt-1">
                  3-39 characters, lowercase letters, numbers, underscores, and hyphens only
                </p>
              </div>

              <div>
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                  placeholder="Enter email address"
                  disabled={isCreating}
                  required
                />
              </div>

              <div>
                <Label htmlFor="password">
                  Password {editingUser && '(leave blank to keep current)'}
                </Label>
                <Input
                  id="password"
                  type="password"
                  value={formData.password}
                  onChange={(e) => setFormData(prev => ({ ...prev, password: e.target.value }))}
                  placeholder={editingUser ? "Leave blank to keep current" : "Enter password"}
                  disabled={isCreating}
                  required={!editingUser}
                />
                {!editingUser && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Must satisfy: {passwordHint()}
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor="userType">User Type</Label>
                <select
                  id="userType"
                  value={formData.userType}
                  onChange={(e) => setFormData(prev => ({ ...prev, userType: e.target.value as 'user' | 'admin' }))}
                  disabled={isCreating}
                  className="w-full px-3 py-2 border border-border rounded-md"
                >
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                </select>
              </div>

              <div>
                <Label htmlFor="status">Status</Label>
                <select
                  id="status"
                  value={formData.status}
                  onChange={(e) => setFormData(prev => ({ ...prev, status: e.target.value as 'active' | 'inactive' | 'pending' | 'deleted' }))}
                  disabled={isCreating}
                  className="w-full px-3 py-2 border border-border rounded-md"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="pending">Pending</option>
                  <option value="deleted">Deleted</option>
                </select>
              </div>

              {editingUser && (
                <div>
                  <Label htmlFor="storageQuota">Storage quota</Label>
                  <Input
                    id="storageQuota"
                    value={formData.storageQuota}
                    onChange={(e) => setFormData(prev => ({ ...prev, storageQuota: e.target.value }))}
                    placeholder="Server default"
                    disabled={isCreating}
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    For example 20G. 0 means no limit, empty uses the server default.
                  </p>
                </div>
              )}

              <div className="flex gap-2 pt-4">
                <Button
                  type="submit"
                  disabled={isCreating}
                  className="flex-1"
                >
                  {isCreating ? 'Processing...' : editingUser ? 'Update User' : 'Create User'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeModal}
                  disabled={isCreating}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
