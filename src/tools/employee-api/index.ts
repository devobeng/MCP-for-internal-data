import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { userContextStorage } from "../../middleware/auth.js";

export function registerEmployeeApiTools(
  server: McpServer,
  getUserContext?: () => { userId: string; orgId: string; role: string },
) {
  server.tool(
    "get_ticket_details",
    `Look up a support ticket from the internal ticketing system.
     Returns ticket status, assignee, priority, and recent updates.`,
    {
      ticket_id: z
        .string()
        .regex(/^TK-\d+$/)
        .describe("Ticket ID in format TK-12345"),
    },
    async ({ ticket_id }, extra) => {
      let ctx: { userId: string; orgId: string; role: string } | undefined;

      // 1. Try passed-in callback
      if (getUserContext) {
        try {
          ctx = getUserContext();
        } catch {
          // Ignore and try other methods
        }
      }

      // 2. Try AsyncLocalStorage (userContextStorage)
      if (!ctx) {
        const stored = userContextStorage.getStore();
        if (stored) {
          ctx = stored;
        }
      }

      // 3. Try extra.authInfo.extra
      if (!ctx && extra?.authInfo?.extra) {
        const authExtra = extra.authInfo.extra as Record<string, any>;
        if (
          typeof authExtra.userId === "string" &&
          typeof authExtra.orgId === "string" &&
          typeof authExtra.role === "string"
        ) {
          ctx = {
            userId: authExtra.userId,
            orgId: authExtra.orgId,
            role: authExtra.role,
          };
        }
      }

      if (!ctx) {
        throw new Error("Unauthorized: No user context available");
      }

      const response = await fetch(
        `${process.env.TICKETING_API_URL}/api/v2/tickets/${ticket_id}`,
        {
          headers: {
            Authorization: `Bearer ${process.env.TICKETING_SERVICE_TOKEN}`,
            "X-On-Behalf-Of": ctx.userId,
          },
        }
      );

      if (response.status === 404) {
        return {
          content: [
            { type: "text", text: `Ticket ${ticket_id} not found.` },
          ],
        };
      }

      if (response.status === 403) {
        return {
          content: [
            {
              type: "text",
              text: `You don't have access to ticket ${ticket_id}.`,
            },
          ],
        };
      }

      const ticket = await response.json() as {
        id: string;
        title: string;
        status: string;
        priority: string;
        assignee?: { name: string };
        created_at: string;
        updates?: Array<{ body: string }>;
      };

      return {
        content: [
          {
            type: "text",
            text: [
              `**${ticket.id}: ${ticket.title}**`,
              `Status: ${ticket.status} | Priority: ${ticket.priority}`,
              `Assignee: ${ticket.assignee?.name ?? "Unassigned"}`,
              `Created: ${ticket.created_at}`,
              "",
              `**Latest Update:**`,
              ticket.updates?.[0]?.body ?? "No updates yet.",
            ].join("\n"),
          },
        ],
      };
    }
  );
}
