import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { getLocalSession } from "@/lib/auth/session";
import { getLocalDb } from "@/lib/db/local-sqlite";

export type BusinessRole = "owner" | "manager" | "staff";

export interface AuthorizedMembership {
  userId: string;
  email: string;
  businessId: string;
  role: BusinessRole;
  displayName: string;
}

/**
 * Verifies the authenticated user and confirms active membership
 * in the requested businessId. Never trusts a browser-supplied businessId
 * without checking `business_users`.
 */
export async function requireBusinessMembership(
  businessId: string,
  allowedRoles: BusinessRole[] = ["owner", "manager", "staff"]
): Promise<
  | { ok: true; membership: AuthorizedMembership }
  | { ok: false; status: 401 | 403; error: string }
> {
  if (!isSupabaseConfigured()) {
    const session = await getLocalSession();
    if (!session) {
      return { ok: false, status: 401, error: "Authentication required" };
    }
    const db = getLocalDb();
    const row = db
      .prepare(
        `SELECT business_id, role, display_name, email, is_active
         FROM business_users
         WHERE business_id = ? AND user_id = ? AND is_active = 1`
      )
      .get(businessId, session.userId) as
      | {
          business_id: string;
          role: string;
          display_name: string;
          email: string;
          is_active: number;
        }
      | undefined;

    if (!row) {
      return {
        ok: false,
        status: 403,
        error: "You do not have access to this business",
      };
    }

    const role = row.role as BusinessRole;
    if (!allowedRoles.includes(role)) {
      return {
        ok: false,
        status: 403,
        error: "Insufficient permissions for this action",
      };
    }

    return {
      ok: true,
      membership: {
        userId: session.userId,
        email: session.email,
        businessId: row.business_id,
        role,
        displayName: row.display_name,
      },
    };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, status: 401, error: "Authentication required" };
  }

  const { data: membership, error: memberError } = await supabase
    .from("business_users")
    .select("business_id, role, display_name, email, is_active")
    .eq("business_id", businessId)
    .eq("user_id", user.id)
    .eq("is_active", true)
    .maybeSingle();

  if (memberError || !membership) {
    return {
      ok: false,
      status: 403,
      error: "You do not have access to this business",
    };
  }

  const role = membership.role as BusinessRole;
  if (!allowedRoles.includes(role)) {
    return {
      ok: false,
      status: 403,
      error: "Insufficient permissions for this action",
    };
  }

  return {
    ok: true,
    membership: {
      userId: user.id,
      email: user.email ?? membership.email,
      businessId: membership.business_id,
      role,
      displayName: membership.display_name,
    },
  };
}
