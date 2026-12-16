import { McpServer } from '@modelcontextprotocol/server'
import { RECIPE_PHOTO_MAX_BYTES } from '../../../convex/lib/recipePhotoLimits'
import { skillCatalogFor } from './skills'
import { accountTools } from './tools/account'
import { calendarTools } from './tools/calendar'
import {
  type AnyToolDefinition,
  registerTools,
  type ToolContext,
} from './tools/define'
import { FILES_EXTENSION } from './tools/files'
import { mealPlanTools } from './tools/mealPlan'
import { noteTools } from './tools/notes'
import { recipeTools } from './tools/recipes'
import { taskTools } from './tools/tasks'
import { viewTools } from './tools/views'
import { registerViewResources } from './views/resources'

export const GATHER_MCP_TOOLS: readonly AnyToolDefinition[] = [
  ...accountTools,
  ...recipeTools,
  ...taskTools,
  ...noteTools,
  ...calendarTools,
  ...mealPlanTools,
  ...viewTools,
]

/**
 * Only what every request needs: what Gather is, the Group rule, and where
 * ids come from. Workflows and domain rules are skills (`./skills/`), which
 * clients load only when a request matches.
 */
export const INSTRUCTIONS = `Gather is the user's household app: recipes, a meal plan, task lists, notes, and calendars, shared within Groups (a household, a club).
- Everything belongs to a Group. Call list_groups first and pass a groupId to every other tool; ask which Group when the user has several and it is unclear. Where groupId is optional, the client can ask the user: leave it out instead of asking in chat.
- IDs come from list tools; never invent them. "Not found" covers both a missing record and one outside that Group.
- Confirm with the user before adding or changing anything they did not clearly ask for.
- Workflows and domain rules are this server's skills: where the client offers them, load the one that matches the request.`

export async function createGatherMcpServer(
  context: ToolContext,
  /** Where recipe photos load from (Convex file storage), for the view CSP. */
  imageOrigin?: string,
): Promise<McpServer> {
  // Clients show these instead of guessing an icon from the domain.
  const site = new URL(context.endpointUrl).origin
  const server = new McpServer(
    {
      name: 'gather',
      title: 'Gather',
      version: '1.0.0',
      websiteUrl: site,
      icons: [
        { src: `${site}/favicon.svg`, mimeType: 'image/svg+xml', sizes: ['any'] },
        { src: `${site}/pwa-192x192.png`, mimeType: 'image/png', sizes: ['192x192'] },
        { src: `${site}/pwa-64x64.png`, mimeType: 'image/png', sizes: ['64x64'] },
      ],
    },
    { instructions: INSTRUCTIONS },
  )
  // Files go inline only, as base64 in the call (APP-1031): no `upload`, so
  // no client is handed an upload target.
  server.server.registerCapabilities({
    extensions: { [FILES_EXTENSION]: { maxInlineBytes: RECIPE_PHOTO_MAX_BYTES } },
  })
  registerTools(server, GATHER_MCP_TOOLS, context)
  registerViewResources(server, context, imageOrigin)
  ;(await skillCatalogFor(context.access)).attach(server)
  return server
}

throw new Error('unreadable fixture')
