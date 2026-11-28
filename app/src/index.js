// Resolver for the panel and setup page. Stubbed in Spec 1 step 2; filled in later steps.
import Resolver from '@forge/resolver';

const resolver = new Resolver();

resolver.define('getState', async ({ payload }) => ({ issueKey: payload?.issueKey || null, built: false }));

export const handler = resolver.getDefinitions();
