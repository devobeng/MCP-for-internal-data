import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { searchEmployees, getUserDepartment } from "../../db/db.js";
import { userContextStorage } from "../../middleware/auth.js";

interface ScopedEmployee {
  name: string;
  email: string;
  department: string;
  role: string;
  start_date?: string;
  manager_id?: string | null;
}

function formatEmployeeList(employees: ScopedEmployee[]): string {
  if (employees.length === 0) {
    return "No employees found matching your search.";
  }

  const formatted = employees
    .map((e) => {
      let line = `- **${e.name}** (${e.email})\n  Role: ${e.role} | Dept: ${e.department}`;
      if (e.start_date) {
        line += ` | Since: ${e.start_date}`;
      }
      if (e.manager_id) {
        line += ` | Manager ID: ${e.manager_id}`;
      }
      return line;
    })
    .join("\n");

  return `Found ${employees.length} employee(s):\n\n${formatted}`;
}

export function registerScopedTools(
  server: McpServer,
  getUserContext?: () => { userId: string; orgId: string; role: string },
) {
  server.tool(
    "search_employees",
    "Search the employee directory. Results are filtered based on your access level.",
    {
      query: z.string().describe("Name, email, or role to search for"),
    },
    async ({ query }, extra) => {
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

      // Enforce access boundaries
      let departmentFilter: string | undefined;

      if (ctx.role === "manager") {
        // Managers see their department only
        departmentFilter = await getUserDepartment(ctx.userId);
      } else if (ctx.role === "employee") {
        // Regular employees see limited fields
        departmentFilter = await getUserDepartment(ctx.userId);
      }
      // Admins and HR see everything — no filter

      const employees = await searchEmployees(query, departmentFilter);

      // Redact sensitive fields based on role
      const results = employees.map((e) => ({
        name: e.name,
        email: e.email,
        department: e.department,
        role: e.role,
        // Only HR and admins see start date and manager info
        ...(["admin", "hr"].includes(ctx.role)
          ? { start_date: e.start_date, manager_id: e.manager_id }
          : {}),
      }));

      return {
        content: [
          {
            type: "text",
            text: formatEmployeeList(results),
          },
        ],
      };
    },
  );
}
