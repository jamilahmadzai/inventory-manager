import { useEffect, useState, type FormEvent } from 'react'
import { Install, type useInstall } from './Install.tsx'
import { Backup } from './Backup.tsx'
import { Check, KeyRound, LogOut, Settings, UserRound, UserRoundPlus } from 'lucide-react'
import { api, signOut, sync, type Snapshot } from './store.ts'
import type { Member, Role } from './inventory.ts'
import { Feedback, Skeleton } from './Feedback.tsx'
import type { Text } from './shared.tsx'

export function roleLabel(role: Role, t: Text) {
  return {
    admin: t('Administrateur', 'Admin'),
    manager: t('Responsable', 'Manager'),
    staff: t('Employé', 'Staff'),
  }[role]
}
type Account = Member & { active: boolean }
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget))
}

export function Team({
  installation,
  offline,
  user,
  t,
  shop,
  refresh,
}: {
  offline: boolean
  installation: ReturnType<typeof useInstall>
  user: Member
  t: Text
  shop: string
  refresh: (data: Snapshot) => void
}) {
  const [members, setMembers] = useState<Account[]>()
  const [panel, setPanel] = useState<'team' | 'settings'>('team')
  const [message, setMessage] = useState<{ at: string; code: string }>()
  const [busy, setBusy] = useState(false)
  const admin = user.role === 'admin'
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!admin || offline) return
    let active = true
    setLoadFailed(false)
    api<Account[]>('team')
      .then((list) => {
        if (!Array.isArray(list)) throw Error('invalid')
        if (active) setMembers(list)
      })
      .catch(() => {
        if (active) setLoadFailed(true)
      })
    return () => {
      active = false
    }
  }, [admin, attempt, offline])
  async function run(at: string, task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setMessage(undefined)
    try {
      await task()
      setMessage({ at, code: 'ok' })
    } catch (e) {
      setMessage({ at, code: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }
  function update(
    data: { action: string; id?: string; role?: Role; active?: boolean },
    form?: HTMLFormElement,
  ) {
    void run(data.action + (data.id ?? ''), async () => {
      setMembers(await api<Account[]>('team', data))
      form?.reset()
    })
  }
  function feedback(at: string) {
    if (message?.at !== at) return null
    const code = message.code
    return (
      <Feedback success={code === 'ok'}>
        {code === 'ok'
          ? t('Enregistré', 'Saved')
          : code === 'duplicate'
            ? t(
                'Identifiant déjà utilisé. Choisissez un autre identifiant.',
                'Username already taken. Choose a different username.',
              )
            : code === 'forbidden'
              ? t('Accès refusé.', 'Access denied.')
              : code === 'offline'
                ? t('Serveur indisponible. Réessayez.', 'Server unavailable. Try again.')
                : t('Vérifiez les champs.', 'Check the fields.')}
      </Feedback>
    )
  }
  const password = t('Mot de passe provisoire', 'Temporary password')
  const hint = t('10 caractères minimum', 'At least 10 characters')
  return (
    <section className="team">
      <div className="profile">
        <span className="avatar">
          <UserRound size={22} />
        </span>
        <div>
          <strong>{user.name}</strong>
          <small>{roleLabel(user.role, t)}</small>
        </div>
        <button className="link" disabled={busy} onClick={() => run('logout', signOut)}>
          <LogOut size={18} />
          {t('Déconnexion', 'Sign out')}
        </button>
      </div>
      {feedback('logout')}
      <p className="permissions">
        {user.role === 'staff'
          ? t(
              'Réceptionnez les livraisons, ajoutez des produits et enregistrez les ventes. Chaque vente réduit le stock partagé.',
              'Receive deliveries, add products and record sales. Each sale reduces shared stock.',
            )
          : admin
            ? t(
                'Gérez les accès de l’équipe, le magasin et les sauvegardes.',
                'Manage team access, shop settings and backups.',
              )
            : t(
                'Ouvrez un produit pour ajuster le stock, modifier le prix ou saisir la quantité réelle.',
                'Open a product to adjust stock in bulk, change its price or enter the actual count.',
              )}
      </p>
      <fieldset disabled={busy || offline} onChange={() => setMessage(undefined)}>
        {admin && (
          <div className="segments pair" role="group" aria-label="Administration">
            {(['team', 'settings'] as const).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={panel === id}
                aria-controls={'admin-' + id}
                onClick={() => setPanel(id)}
              >
                {id === 'team' ? t('Équipe', 'Team') : t('Réglages', 'Settings')}
              </button>
            ))}
          </div>
        )}
        {admin && (
          <div id="admin-team" hidden={panel !== 'team'}>
            {loadFailed ? (
              <>
                <Feedback>{t('Équipe indisponible.', 'Could not load the team.')}</Feedback>
                <button className="link" onClick={() => setAttempt(attempt + 1)}>
                  {t('Réessayer', 'Retry')}
                </button>
              </>
            ) : (
              !members && !offline && <Skeleton t={t} rows={2} />
            )}
            {members
              ?.filter((m) => m.id !== user.id)
              .map((m) => (
                <details key={m.id}>
                  <summary>
                    <UserRound size={20} />
                    <span>
                      {m.name} · {m.active ? roleLabel(m.role, t) : t('Désactivé', 'Disabled')}
                    </span>
                  </summary>
                  <button
                    className="secondary"
                    onClick={() =>
                      update({
                        action: 'role',
                        id: m.id,
                        role: m.role === 'staff' ? 'manager' : 'staff',
                      })
                    }
                  >
                    {m.role === 'staff'
                      ? t('Nommer responsable', 'Make Manager')
                      : t('Passer en employé', 'Make Staff')}
                  </button>
                  {feedback('role' + m.id)}
                  <button
                    className="link"
                    onClick={() => update({ action: 'active', id: m.id, active: !m.active })}
                  >
                    {m.active
                      ? t('Désactiver le compte', 'Disable account')
                      : t('Réactiver le compte', 'Enable account')}
                  </button>
                  {feedback('active' + m.id)}
                  <button className="link" onClick={() => update({ action: 'signout', id: m.id })}>
                    {t('Fermer les sessions', 'Sign out all devices')}
                  </button>
                  {feedback('signout' + m.id)}
                  <form
                    onSubmit={(e) =>
                      update({ ...fields(e), action: 'reset', id: m.id }, e.currentTarget)
                    }
                  >
                    <label>
                      {password}
                      <input
                        type="password"
                        autoComplete="new-password"
                        name="password"
                        minLength={10}
                        maxLength={128}
                        required
                      />
                    </label>
                    <button className="link">
                      {t('Réinitialiser le mot de passe', 'Reset password')}
                    </button>
                    {feedback('reset' + m.id)}
                  </form>
                </details>
              ))}
            <details className="add-member">
              <summary>
                <UserRoundPlus size={20} />
                {t('Ajouter un membre', 'Add team member')}
              </summary>
              <form onSubmit={(e) => update({ ...fields(e), action: 'add' }, e.currentTarget)}>
                <label>
                  {t('Identifiant', 'Username')}
                  <input
                    name="name"
                    aria-invalid={message?.at === 'add' && message.code === 'duplicate'}
                    required
                    minLength={2}
                    maxLength={40}
                    autoCapitalize="none"
                    autoComplete="off"
                  />
                </label>
                <fieldset className="role-picker">
                  <legend>{t('Rôle', 'Role')}</legend>
                  <div>
                    {(['staff', 'manager'] as const).map((role) => (
                      <label key={role}>
                        <input type="radio" name="role" value={role} defaultChecked={role === 'staff'} />
                        <span>
                          <Check size={18} strokeWidth={2.5} aria-hidden="true" />
                          {roleLabel(role, t)}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label>
                  {password}
                  <input
                    name="password"
                    type="password"
                    minLength={10}
                    maxLength={128}
                    autoComplete="new-password"
                    required
                  />
                </label>
                <small>{hint}</small>
                <button className="primary">{t('Créer le compte', 'Create account')}</button>
                {feedback('add')}
              </form>
            </details>
          </div>
        )}
        <div id="admin-settings" hidden={admin && panel !== 'settings'}>
          {admin && (
            <>
              <Backup t={t} />
              <details>
                <summary>
                  <Settings size={20} />
                  {t('Nom du magasin', 'Shop name')}
                </summary>
                <form
                  onSubmit={(e) => {
                    const data = fields(e)
                    void run('shop', async () => refresh(await sync(undefined, 'settings', data)))
                  }}
                >
                  <label>
                    {t('Nom du magasin', 'Shop name')}
                    <input name="name" defaultValue={shop} maxLength={64} required />
                  </label>
                  <button className="secondary">{t('Enregistrer', 'Save settings')}</button>
                  {feedback('shop')}
                </form>
              </details>
            </>
          )}
          <details>
            <summary>
              <KeyRound size={20} />
              {t('Changer mon mot de passe', 'Change my password')}
            </summary>
            <form
              onSubmit={(e) => {
                const data = fields(e)
                const form = e.currentTarget
                void run('password', async () => {
                  await api('password', data)
                  form.reset()
                })
              }}
            >
              <label>
                {t('Mot de passe actuel', 'Current password')}
                <input
                  name="current"
                  type="password"
                  minLength={10}
                  maxLength={128}
                  autoComplete="current-password"
                  required
                />
              </label>
              <label>
                {t('Nouveau mot de passe', 'New password')}
                <input
                  name="next"
                  type="password"
                  minLength={10}
                  maxLength={128}
                  autoComplete="new-password"
                  required
                />
              </label>
              <small>{hint}</small>
              <button className="secondary">{t('Enregistrer', 'Update password')}</button>
              {feedback('password')}
            </form>
          </details>
          <Install {...installation} t={t} />
        </div>
      </fieldset>
    </section>
  )
}
