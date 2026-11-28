import { legalPageUrl } from '@gather/core/legal'
import { createFileRoute } from '@tanstack/react-router'
import { AccountDeleteSettings } from '../../components/account/AccountDeleteSettings'
import { ManageAccount } from '../../components/account/ManageAccount'
import { SignedInDevices } from '../../components/account/SignedInDevices'
import { SignedInTvs } from '../../components/account/SignedInTvs'
import { DataExportSettings } from '../../components/settings/DataExportSettings'
import { ProfilePanel } from '../../lib/auth'
import { useI18n, useMessages } from '../../lib/i18n'

export const Route = createFileRoute('/_app/account')({
  component: AccountPage,
})

function AccountPage() {
  const messages = useMessages()
  const { locale } = useI18n()

  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <h1 className="m-0 mb-4 text-xl font-bold">
        {messages.shell.routes.account.title}
      </h1>
      <ProfilePanel />
      <ManageAccount />
      <SignedInDevices />
      <SignedInTvs />
      <DataExportSettings />
      <AccountDeleteSettings />
      <p className="m-0 text-sm text-[var(--muted)]">
        <a
          href={legalPageUrl('privacy', locale)}
          className="underline-offset-2 hover:underline"
        >
          {messages.legal.privacy}
        </a>
      </p>
    </div>
  )
}
