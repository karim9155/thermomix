import { Eye } from 'lucide-react'

/**
 * Wraps the controls of a detail page. With write access it renders them
 * as they are. Without it, everything stays visible but inert: a disabled
 * <fieldset> turns off every button, input and select inside it —
 * including those of client components — while links keep working.
 *
 * Comfort only: the server actions behind these controls check access
 * themselves (lib/admin/guard.ts) and would refuse anyway.
 */
export function WriteArea({ allowed, children }: { allowed: boolean; children: React.ReactNode }) {
  if (allowed) return <>{children}</>

  return (
    <>
      <p className="admin-readonly-note">
        <Eye size={15} aria-hidden /> Lecture seule : vous pouvez consulter cette page mais pas la
        modifier.
      </p>
      <fieldset disabled className="admin-readonly">
        {children}
      </fieldset>
    </>
  )
}
