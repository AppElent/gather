import {
  acceptedContent,
  type CallToolResult,
  type InputRequiredResult,
  inputRequired,
  inputResponse,
  type ServerContext,
} from '@modelcontextprotocol/server'
import { z } from 'zod'
import {
  type AnyToolDefinition,
  myGroups,
  type ToolContext,
  ToolInputError,
} from './define'
import { groupId } from './shared'

/**
 * Elicitation (MCP 2026-07-28, multi-round-trip): a tool answers
 * `input_required`, the client asks the user, and retries the same call with
 * their answers in `inputResponses`. Nothing is kept between the rounds: the
 * retry carries the same arguments, so it is decided again from them.
 * Only clients that declare form elicitation get here; others keep the chat
 * path (the agent asks, then passes `groupId` or `replace`).
 */

export const optionalGroupId = groupId
  .optional()
  .describe(
    'The Group to act in: an id from list_groups. Leave it out only when the user has several Groups and has not said which; Gather then asks the user to pick one.',
  )

/** A write the user confirms before it happens, when it would change something. */
export type Confirmation<Args> = {
  /**
   * The question for this call, or undefined when there is nothing to
   * confirm (for plan_meal: the slot is empty). Runs with the Group chosen.
   */
  question: (args: Args, context: ToolContext) => Promise<string | undefined>
  /**
   * Asked together with the Group, when the agent left the Group out: one
   * form instead of two rounds. Undefined when these arguments need none.
   */
  withGroup?: (args: Args) => string | undefined
}

const GROUP_KEY = 'group'
const CONFIRM_KEY = 'confirm'

const confirmAnswer = z.object({ confirm: z.boolean() })
const groupAnswer = z.object({
  groupId: z.string().min(1),
  confirm: z.boolean().optional(),
})

type Answered =
  | { args: Record<string, unknown> }
  | { result: CallToolResult | InputRequiredResult }

/** Nothing was done, because the user said no or closed the question. */
export function notDone(tool: AnyToolDefinition, reason: string): CallToolResult {
  const message =
    tool.access === 'write' ? `Not saved: ${reason}` : `Nothing read: ${reason}`
  return {
    content: [{ type: 'text', text: message }],
    structuredContent: { done: false, message },
  }
}

function declined(ctx: ServerContext, key: string) {
  const view = inputResponse(ctx.mcpReq.inputResponses, key)
  return view.kind === 'elicit' && view.action !== 'accept'
}

/**
 * Asks the user what the agent left open: the Group, and the tool's
 * confirmation. Answers the call's arguments with the Group filled in, or
 * the result to return instead (a question, or "not saved").
 */
export async function askFirst(
  tool: AnyToolDefinition,
  args: Record<string, unknown>,
  context: ToolContext,
  ctx: ServerContext,
): Promise<Answered> {
  /** The answer to a confirmation asked with the Group, if one was. */
  let confirmedWithGroup: boolean | undefined
  if ('groupId' in tool.input && args.groupId === undefined) {
    if (declined(ctx, GROUP_KEY))
      return { result: notDone(tool, 'the user did not pick a Group.') }
    const groups = await myGroups(context)
    if (groups.length === 0)
      throw new ToolInputError(
        'The user is not in any Group yet. They can make one in Gather.',
      )
    const withGroup = tool.confirm?.withGroup?.(args as never)
    const picked = acceptedContent(
      ctx.mcpReq.inputResponses,
      GROUP_KEY,
      groupAnswer,
    )
    if (!picked || !groups.some((g) => g._id === picked.groupId)) {
      return {
        result: inputRequired({
          inputRequests: {
            [GROUP_KEY]: inputRequired.elicit({
              message: `Which Group should Gather use for "${tool.title}"?`,
              requestedSchema: {
                type: 'object',
                properties: {
                  groupId: {
                    type: 'string',
                    title: 'Group',
                    oneOf: groups.map((g) => ({ const: g._id, title: g.name })),
                  },
                  ...(withGroup
                    ? {
                        confirm: {
                          type: 'boolean',
                          title: withGroup,
                          default: false,
                        },
                      }
                    : {}),
                },
                required: ['groupId'],
              },
            }),
          },
        }),
      }
    }
    args = { ...args, groupId: picked.groupId }
    if (withGroup) confirmedWithGroup = picked.confirm === true
  }

  const question = await tool.confirm?.question(args as never, context)
  if (question && confirmedWithGroup !== true) {
    if (confirmedWithGroup === false || declined(ctx, CONFIRM_KEY))
      return { result: notDone(tool, 'the user did not confirm.') }
    const answer = acceptedContent(
      ctx.mcpReq.inputResponses,
      CONFIRM_KEY,
      confirmAnswer,
    )
    if (answer?.confirm === false)
      return { result: notDone(tool, 'the user did not confirm.') }
    if (answer?.confirm !== true)
      return {
        result: inputRequired({
          inputRequests: {
            [CONFIRM_KEY]: inputRequired.elicit({
              message: question,
              requestedSchema: {
                type: 'object',
                properties: {
                  confirm: { type: 'boolean', title: 'Yes', default: false },
                },
                required: ['confirm'],
              },
            }),
          },
        }),
      }
  }
  return { args }
}
