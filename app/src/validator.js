// Done gate. Stub: allows every transition until Spec 3 builds the real check.
// It is not attached to any workflow yet, so it changes nothing on the site.
export const validate = async (args) => {
  console.log(JSON.stringify({ evt: 'gate_stub', issueKey: args?.issue?.key || null }));
  return { result: true };
};
