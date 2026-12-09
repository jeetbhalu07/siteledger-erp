/**
 * Hostile markup stored as ordinary text (names) by the E2E seed and typed into forms by xss.spec.ts.
 * Every payload tries to set window.__xss; the test asserts it never does and that the text shows literally.
 */
export const XSS = {
  orgName: `<img src=x onerror="window.__xss='org'"> Probe Org`,
  adminName: `<svg onload="window.__xss='admin'"></svg> Probe Admin`,
  memberName: `Probe <script>window.__xss='member'</script> Member`,
  formName: `"><img src=x onerror="window.__xss='form'"> Probe Form`,
} as const;
