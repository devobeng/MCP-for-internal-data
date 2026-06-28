import { Request, Response, NextFunction } from "express";
import { AsyncLocalStorage } from "node:async_hooks";
import { getUserRole } from "../db/db.js";

interface AuthenticatedRequest extends Request {
  userId?: string;
  orgId?: string;
  auth?: {
    token: string;
    clientId: string;
    scopes: string[];
    extra: {
      userId: string;
      orgId: string;
      role: string;
    };
  };
}

export const userContextStorage = new AsyncLocalStorage<{
  userId: string;
  orgId: string;
  role: string;
}>();

export async function authMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing authorization header" });
  }

  const token = authHeader.slice(7);

  try {
    // Validate against your internal auth system
    const claims = validateInternalToken(token);
    req.userId = claims.sub;
    req.orgId = claims.org;

    // Fetch role from database
    const role = await getUserRole(claims.sub);

    req.auth = {
      token,
      clientId: claims.sub,
      scopes: [],
      extra: {
        userId: claims.sub,
        orgId: claims.org,
        role: role,
      },
    };

    userContextStorage.run(
      { userId: claims.sub, orgId: claims.org, role },
      () => {
        next();
      },
    );
  } catch {
    return res.status(403).json({ error: "Invalid token" });
  }
}

function validateInternalToken(token: string) {
  // Replace with your actual token validation:
  // - JWT verification against your auth service
  // - API key lookup in your database
  // - Session token validation against Redis
  // This is a placeholder
  return { sub: "user-123", org: "org-456" };
}
