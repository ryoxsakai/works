export const MCP_SCOPE = "schedule:read";
export const KDP_WRITE_SCOPE = "kdp:write";
export const PRINT_WRITE_SCOPE = "print:write";
export const GRAMMAR1_IMPORT_SCOPE = "print:grammar1-import";
export const PRINT_READ_SCOPE = "print:read";
export const PRINT_MANAGE_SCOPE = "print:manage";
export const MATERIALS_READ_SCOPE = "materials:read";
export const MATERIALS_MANAGE_SCOPE = "materials:manage";
export const STUDENTS_READ_SCOPE = "students:read";
export const STUDENTS_MANAGE_SCOPE = "students:manage";
export const printManagementEnabled = env => env.WORKS_PRINT_MANAGEMENT_ENABLED === "true";
export const isPrintManagementScope = scope => scope === PRINT_READ_SCOPE || scope === PRINT_MANAGE_SCOPE;
export const materialsManagementEnabled = env => env.WORKS_MATERIAL_MANAGEMENT_ENABLED === "true";
export const isMaterialsManagementScope = scope => scope === MATERIALS_READ_SCOPE || scope === MATERIALS_MANAGE_SCOPE;
export const studentManagementEnabled = env => env.WORKS_STUDENT_MANAGEMENT_ENABLED === "true";
export const isStudentManagementScope = scope => scope === STUDENTS_READ_SCOPE || scope === STUDENTS_MANAGE_SCOPE;
export const isIsolatedManagementScope = scope => isPrintManagementScope(scope) || isMaterialsManagementScope(scope) || isStudentManagementScope(scope);
export const isolatedManagementEnabled = (env,scope) => isPrintManagementScope(scope) ? printManagementEnabled(env) : isMaterialsManagementScope(scope) ? materialsManagementEnabled(env) : isStudentManagementScope(scope) ? studentManagementEnabled(env) : false;

// Release gate: enabling it requires an owner-approved authentication change.
// Never add this scope to an existing code, access token, or refresh family.
export const kdpMcpWriteEnabled = (env) => env.KDP_MCP_WRITE_ENABLED === "true";
export const printMcpWriteEnabled = env => env.PRINT_MCP_WRITE_ENABLED === "true";
export const grammar1ImportEnabled = env => env.PRINT_GRAMMAR1_IMPORT_ENABLED === "true";
export const mcpScopes = env => [MCP_SCOPE, ...(kdpMcpWriteEnabled(env) ? [KDP_WRITE_SCOPE] : []),
  ...(printMcpWriteEnabled(env) ? [PRINT_WRITE_SCOPE] : []),
  ...(grammar1ImportEnabled(env) ? [GRAMMAR1_IMPORT_SCOPE] : []),
  ...(printManagementEnabled(env) ? [PRINT_READ_SCOPE, PRINT_MANAGE_SCOPE] : []),
  ...(materialsManagementEnabled(env) ? [MATERIALS_READ_SCOPE, MATERIALS_MANAGE_SCOPE] : []),
  ...(studentManagementEnabled(env) ? [STUDENTS_READ_SCOPE, STUDENTS_MANAGE_SCOPE] : [])];
export function canonicalMcpScope(value) {
  if (value === PRINT_WRITE_SCOPE || value === GRAMMAR1_IMPORT_SCOPE || isIsolatedManagementScope(value)) return value;
  const scopes = String(value).split(" ");
  const supported = [MCP_SCOPE, KDP_WRITE_SCOPE];
  if (!scopes.includes(MCP_SCOPE) || new Set(scopes).size !== scopes.length ||
      scopes.some(scope => !supported.includes(scope))) return null;
  return supported.filter(scope=>scopes.includes(scope)).join(" ");
}
export function supportedMcpScope(env, value) {
  const canonical = canonicalMcpScope(value);
  return canonical !== null && canonical.split(" ").every(x=>mcpScopes(env).includes(x));
}
export function requirePrintWrite(env, auth) {
  if (!printMcpWriteEnabled(env) || !auth?.fid || !auth.scope?.split(" ").includes(PRINT_WRITE_SCOPE))
    throw Object.assign(new Error("テスト印刷の編集には、新しい接続で print:write の明示的な同意が必要です。"), {status:403});
}
export function requireKdpWrite(env, auth) {
  if (!kdpMcpWriteEnabled(env))
    throw Object.assign(new Error("KDP MCP editing is not enabled"), { status: 403 });
  if (!auth?.fid || !auth.scope?.split(" ").includes(KDP_WRITE_SCOPE))
    throw Object.assign(new Error("KDP editing requires a new OAuth connection with explicit kdp:write consent; existing grants cannot be upgraded by refresh"), { status: 403 });
}
