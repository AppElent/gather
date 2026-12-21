import { createFileRoute } from '@tanstack/react-router'
import { WhatsNewPage } from '../../../components/whats-new/WhatsNewPage'

export const Route = createFileRoute('/_app/settings/whats-new')({
  component: WhatsNewPage,
})
