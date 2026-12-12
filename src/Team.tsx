import { useEffect, useState, type FormEvent } from 'react'
import { Install, type useInstall } from './Install.tsx'
import { Backup } from './Backup.tsx'
import { LogOut, Users } from 'lucide-react'
import { api, type Snapshot } from './store.ts'
import type { Member, Role } from './inventory.ts'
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
  user,
  t,
  shop,
  refresh,
}: {
  installation: ReturnType<typeof useInstall>
  user: Member
  t: Text
  shop: string
  refresh: (data: Snapshot) => void
}) {
  const [members, setMembers] = useState<Account[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const admin = user.role === 'admin'
  useEffect(() => {
    if (admin)
      api<Account[]>('team')
        .then(setMembers)
        .catch(() => setMessage('offline'))
  }, [admin])
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      await task()
      setMessage('ok')
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function update(data: unknown, form?: HTMLFormElement) {
    void run(async () => {
      setMembers(await api<Account[]>('team', data))
      form?.reset()
    })
  }
  const password = t('Mot de passe provisoire', 'Temporary password')
  const hint = t('10 caractères minimum', 'At least 10 characters')
  return (
    <section className="team">
      <div className="between">
        <div>
          <strong>{user.name}</strong>
          <small>{roleLabel(user.role, t)}</small>
        </div>
        <button
          className="link"
          onClick={() =>
            run(async () => {
              await api('logout', {})
              window.dispatchEvent(new Event('signed-out'))
            })
          }
        >
          <LogOut size={18} />
          {t('Déconnexion', 'Sign out')}
        </button>
      </div>
      {message && (
        <p className={message === 'ok' ? 'success' : 'error'} role="status">
          {message === 'ok'
            ? t('Enregistré', 'Saved')
            : message === 'duplicate'
              ? t('Identifiant déjà utilisé.', 'Username already taken.')
              : message === 'forbidden'
                ? t('Accès refusé.', 'Access denied.')
                : message === 'offline'
                  ? t('Serveur indisponible.', 'Server unavailable.')
                  : t('Vérifiez les champs.', 'Check the fields.')}
        </p>
      )}
      <p>
        {user.role === 'staff'
          ? t(
              'Réceptionnez les livraisons, ajoutez des produits et enregistrez les ventes. Chaque vente réduit le stock partagé.',
              'Receive deliveries, add products and record sales. Each sale reduces shared stock.',
            )
          : t(
              'Ouvrez un produit pour ajouter ou retirer des unités en lot. « Prix et stock » permet de modifier le prix ou de saisir la quantité réelle.',
              'Open a product to add or remove units in bulk. Choose Price and stock to change the price or enter the actual count.',
            )}
      </p>
      <fieldset disabled={busy}>
        {admin && (
          <>
            <h2>
              <Users size={20} /> {t('Équipe', 'Team')}
            </h2>
            <small>
              {t(
                'Vous seul gérez les comptes et les réglages.',
                'Only you manage accounts and settings.',
              )}
            </small>
            {members
              .filter((m) => m.id !== user.id)
              .map((m) => (
                <details key={m.id}>
                  <summary>
                    {m.name} · {m.active ? roleLabel(m.role, t) : t('Désactivé', 'Disabled')}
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
                  <button
                    className="link"
                    onClick={() => update({ action: 'active', id: m.id, active: !m.active })}
                  >
                    {m.active
                      ? t('Désactiver le compte', 'Disable account')
                      : t('Réactiver le compte', 'Enable account')}
                  </button>
                  <button className="link" onClick={() => update({ action: 'signout', id: m.id })}>
                    {t('Fermer les sessions', 'Sign out all devices')}
                  </button>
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
                  </form>
                </details>
              ))}
            <details>
              <summary>{t('Ajouter un membre', 'Add team member')}</summary>
              <form onSubmit={(e) => update({ ...fields(e), action: 'add' }, e.currentTarget)}>
                <label>
                  {t('Identifiant', 'Username')}
                  <input
                    name="name"
                    required
                    minLength={2}
                    maxLength={40}
                    autoCapitalize="none"
                    autoComplete="off"
                  />
                </label>
                <label>
                  {t('Rôle', 'Role')}
                  <select name="role">
                    <option value="staff">{roleLabel('staff', t)}</option>
                    <option value="manager">{roleLabel('manager', t)}</option>
                  </select>
                </label>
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
              </form>
            </details>
            <Backup t={t} />
            <details>
              <summary>{t('Réglages', 'Settings')}</summary>
              <form
                onSubmit={(e) => {
                  const data = fields(e)
                  void run(async () => refresh(await api<Snapshot>('settings', data)))
                }}
              >
                <label>
                  {t('Nom du magasin', 'Shop name')}
                  <input name="name" defaultValue={shop} maxLength={64} required />
                </label>
                <button className="secondary">{t('Enregistrer', 'Save settings')}</button>
              </form>
            </details>
          </>
        )}
        <details>
          <summary>{t('Changer mon mot de passe', 'Change my password')}</summary>
          <form
            onSubmit={(e) => {
              const data = fields(e)
              const form = e.currentTarget
              void run(async () => {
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
          </form>
        </details>
      </fieldset>
      <Install {...installation} t={t} />
      <h3>{t('Essai local', 'Local trial')}</h3>
      <p>
        {t(
          'Stock partagé entre les sessions de cet ordinateur. Utilisez uniquement des produits fictifs.',
          'Stock is shared between sessions on this computer. Use sample products only.',
        )}
      </p>
    </section>
  )
}
