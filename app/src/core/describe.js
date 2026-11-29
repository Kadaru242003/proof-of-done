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
  if (link.source !== 'confluence') return `Web link (${link.domain || 'unknown site'})`;
  if (link.titleSource === 'viewer') return 'Confluence page, title confirmed by a viewer with access';
  if (link.titleSource === 'unconfirmed') return 'Confluence page, title not visible to the app yet';
  return 'Confluence page';
}
