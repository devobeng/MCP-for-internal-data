import {
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import pg from "pg";

const pool = new pg.Pool({
  connectionString: process.env.INTERNAL_DB_URL,
  max: 10,
  idleTimeoutMillis: 30000,
});

/**
 * Generates a comprehensive org overview by aggregating data from
 * employees, departments, projects, and their relationships.
 */
async function generateOrgOverview(): Promise<string> {
  const deptResult = await pool.query<{ department: string; count: string }>(
    `SELECT department, COUNT(*)::text AS count
     FROM employees
     GROUP BY department
     ORDER BY COUNT(*) DESC`
  );

  const totalResult = await pool.query<{ total: string }>(
    `SELECT COUNT(*)::text AS total FROM employees`
  );
  const totalEmployees = totalResult.rows[0]?.total ?? "0";

  const projectResult = await pool.query<{ status: string; count: string }>(
    `SELECT status, COUNT(*)::text AS count
     FROM projects
     GROUP BY status
     ORDER BY status`
  );

  const activeProjectsResult = await pool.query<{
    project_name: string;
    lead_name: string;
    department: string;
    deadline: string | null;
  }>(
    `SELECT p.name AS project_name,
            COALESCE(e.name, 'Unassigned') AS lead_name,
            p.department,
            p.deadline::text
     FROM projects p
     LEFT JOIN employees e ON e.id = p.lead_id
     WHERE p.status = 'active'
     ORDER BY p.deadline ASC NULLS LAST`
  );

  const managersResult = await pool.query<{
    manager_name: string;
    department: string;
    direct_reports: string;
  }>(
    `SELECT m.name AS manager_name,
            m.department,
            COUNT(e.id)::text AS direct_reports
     FROM employees e
     JOIN employees m ON m.id = e.manager_id
     GROUP BY m.id, m.name, m.department
     ORDER BY COUNT(e.id) DESC`
  );

  const lines: string[] = [];

  lines.push("# Organization Overview");
  lines.push("");
  lines.push(`**Total Employees:** ${totalEmployees}`);
  lines.push("");

  lines.push("## Departments");
  if (deptResult.rows.length > 0) {
    for (const row of deptResult.rows) {
      lines.push(`- **${row.department}**: ${row.count} employee(s)`);
    }
  } else {
    lines.push("- No departments found.");
  }
  lines.push("");

  lines.push("## Projects Summary");
  if (projectResult.rows.length > 0) {
    for (const row of projectResult.rows) {
      lines.push(`- **${row.status}**: ${row.count} project(s)`);
    }
  } else {
    lines.push("- No projects found.");
  }
  lines.push("");

  if (activeProjectsResult.rows.length > 0) {
    lines.push("## Active Projects");
    for (const p of activeProjectsResult.rows) {
      const deadline = p.deadline ?? "No deadline";
      lines.push(
        `- **${p.project_name}** — Lead: ${p.lead_name} | Dept: ${p.department} | Deadline: ${deadline}`
      );
    }
    lines.push("");
  }

  if (managersResult.rows.length > 0) {
    lines.push("## Management Structure");
    for (const m of managersResult.rows) {
      lines.push(
        `- **${m.manager_name}** (${m.department}) — ${m.direct_reports} direct report(s)`
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Returns detailed information about a specific department including
 * its employees, roles, projects, and management chain.
 */
async function getDepartmentDetails(name: string): Promise<string> {
  const employeesResult = await pool.query<{
    name: string;
    email: string;
    role: string;
    start_date: string;
    manager_name: string | null;
  }>(
    `SELECT e.name, e.email, e.role, e.start_date::text,
            m.name AS manager_name
     FROM employees e
     LEFT JOIN employees m ON m.id = e.manager_id
     WHERE e.department ILIKE $1
     ORDER BY e.name`,
    [name]
  );

  if (employeesResult.rows.length === 0) {
    return `# Department: ${name}\n\nNo employees found in this department.`;
  }

  const projectsResult = await pool.query<{
    name: string;
    status: string;
    lead_name: string;
    deadline: string | null;
  }>(
    `SELECT p.name, p.status,
            COALESCE(e.name, 'Unassigned') AS lead_name,
            p.deadline::text
     FROM projects p
     LEFT JOIN employees e ON e.id = p.lead_id
     WHERE p.department ILIKE $1
     ORDER BY p.status, p.name`,
    [name]
  );

  const rolesResult = await pool.query<{ role: string; count: string }>(
    `SELECT role, COUNT(*)::text AS count
     FROM employees
     WHERE department ILIKE $1
     GROUP BY role
     ORDER BY COUNT(*) DESC`,
    [name]
  );

  const lines: string[] = [];

  lines.push(`# Department: ${name}`);
  lines.push("");
  lines.push(`**Headcount:** ${employeesResult.rows.length}`);
  lines.push("");

  if (rolesResult.rows.length > 0) {
    lines.push("## Roles");
    for (const r of rolesResult.rows) {
      lines.push(`- **${r.role}**: ${r.count}`);
    }
    lines.push("");
  }

  lines.push("## Team Members");
  for (const e of employeesResult.rows) {
    const manager = e.manager_name ? `Reports to: ${e.manager_name}` : "No manager";
    lines.push(
      `- **${e.name}** (${e.email}) — ${e.role} | Since: ${e.start_date} | ${manager}`
    );
  }
  lines.push("");

  if (projectsResult.rows.length > 0) {
    lines.push("## Projects");
    for (const p of projectsResult.rows) {
      const deadline = p.deadline ?? "No deadline";
      lines.push(
        `- **${p.name}** [${p.status}] — Lead: ${p.lead_name} | Deadline: ${deadline}`
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function registerResources(server: McpServer) {
  // Static resource: org chart overview
  server.resource(
    "org-structure",
    "internal://org-structure",
    {
      description:
        "Overview of the organization structure including departments and leadership",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: await generateOrgOverview(),
        },
      ],
    }),
  );

  // Dynamic resource template: department details
  server.resource(
    "department-info",
    new ResourceTemplate("internal://departments/{name}", {
      list: undefined,
    }),
    {
      description: "Detailed information about a specific department",
      mimeType: "text/markdown",
    },
    async (uri, variables) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: await getDepartmentDetails(variables.name as string),
        },
      ],
    }),
  );
}
