// Plain-language labels for the UI. One place, so the panel, the agent and the write-up say the same thing.
export function describeRequirement(r) {
  if (!r) return 'Needs a requirement';
  switch (r.type) {
    case 'linkedDoc': return `Linked doc whose title contains "${r.titleContains}"`;
    case 'checkRecorded': return `Check "${r.name}" recorded as PASS`;
    case 'noOpenBlocker': return 'No open item blocking this one';
    case 'linkedIssueResolved': return `Linked item (${r.linkType}) resolved as Done`;
    case 'fieldSet': return `Field ${r.fieldId} has a value`;
    case 'attachment': return `Attachment matching "${r.namePattern}"`;
    default: return 'Unknown requirement';
  }
}

export function describeLinkSource(link) {
  if (link.source === 'confluence-web') return 'Confluence page on this site (linked as a web link, title as entered)';
  if (link.source !== 'confluence') return `Web link (${link.domain || 'unknown site'})`;
  return link.titleSource === 'hidden' ? 'Confluence page, title not visible to the app' : 'Confluence page';
}
