// Specific workflows come before general searches ("renew a customer's pawn ticket").
export const guides = [
  { question: 'Register a customer', match: /\b(?:add|create|register|new)\s+(?:(?:a|another|new)\s+)*(?:customer|client)s?\b|\bcustomer registration\b/i, text: 'Open Customers, choose New customer, enter the customer’s details and save the record.', to: '/customers', link: 'Customers', permission: 'customers.manage' },
  { question: 'Record a part payment', match: /\b(part(?:ial)?[\s-]*(?:pay\w*|instal\w*)|pay (?:part|some)|instal+ments?)\b/i, text: 'Open Part Payment and select the pawn ticket. Enter the amount received and check the payment details before confirming.', to: '/pawning/part-payment', link: 'Part Payment', permission: 'pawn.part_payment' },
  { question: 'Renew a pawn ticket', match: /\b(renew\w*|extend (?:my |a |the )?(?:pawn|loan|ticket))\b/i, text: 'Open Renewal and find the existing ticket. Select it to review the renewal details and the amount due before confirming.', to: '/pawning/renewal', link: 'Renewal', permission: 'pawn.renew' },
  { question: 'Redeem a pawn ticket', match: /\b(redeem\w*|redemption|release (?:my |the )?(?:gold|items?)|pay off)\b/i, text: 'Open Redemption and select the ticket. Review the full amount payable before recording the payment and releasing the pledged items.', to: '/pawning/redeem', link: 'Redemption', permission: 'pawn.redeem' },
  { question: 'Create a new pawn', match: /\b(new|create|issue|start|open)\b.{0,30}\b(pawn|loan)\b/i, text: 'Open New Pawn and find the customer by NIC. Add the pledged items, choose the scheme and review the loan amount before submitting.', to: '/pawning/new', link: 'New Pawn', permission: 'pawn.create' },
  { question: 'Print a payment receipt', match: /\b(?:re)?print\w*\b.*\breceipt\b|\breceipt\b.*\bprint\b/i, text: 'Find the ticket in Ticket Search and open it. In its transaction list, use the printer icon beside the payment to open the receipt preview.', to: '/pawning/search', link: 'Ticket Search', permission: 'pawn.view' },
  { question: 'Find a pawn ticket', match: /\b(pawns?|loans?|receipts?|stock (?:no|number)|pawn tickets?)\b/i, text: 'Open Ticket Search and enter the receipt number, ticket number, stock number, customer NIC or name. Open the matching ticket to see its details and status.', to: '/pawning/search', link: 'Ticket Search', permission: 'pawn.view' },
  { question: 'Find a customer', match: /\b(customers?|clients?|nic)\b/i, text: 'Open Customers and search by NIC, name, customer code or phone number. Select a result to open the customer’s record.', to: '/customers', link: 'Customers', permission: 'customers.view' },
  { question: 'Check the cash book', match: /\bcash\s*book\b/i, text: 'Open Accounting → Cash Book to review cash movements for the selected branch.', to: '/accounting/cash-book', link: 'Cash Book', permission: 'accounting.view' },
  { question: 'Find an arrears letter', match: /\b(arrears|overdue letters?)\b/i, text: 'Open Arrears Letters to see letters that are due and review letters already issued.', to: '/arrears/letters', link: 'Arrears Letters', permission: 'arrears.view' },
  { question: 'Check SMS history', match: /\b(sms|text message)s?\b/i, text: 'Open SMS → History to review messages and their delivery status.', to: '/sms/history', link: 'SMS History', permission: 'sms.view' },
  { question: 'Find a report', match: /\breports?\b/i, text: 'Open Reports, select the report you need and set its filters to choose which records to include.', to: '/reports', link: 'Reports', permission: 'reports.view' },
]

type Answer = { text: string; to?: string; link?: string; tab?: 'Create ticket' | 'Site tickets' | 'Announcements' | 'Guides' }

export function answerQuestion(prompt: string, can: (permission: string) => boolean): Answer {
  const text = prompt.trim()
  if (/\bwhat(?:'s| is| does)\s+(?:(?:a|the|this)\s+)?(?:pawning|pawn ticket|system)\b/i.test(text))
    return { text: 'In Sampath Pawning, a customer pledges an item for a loan. The pawn ticket records the customer, pledged items and loan details. Staff use that ticket to look up the loan, record payments, renew it or redeem the items.', tab: 'Guides', link: 'Browse guides' }
  if (/\b(announcements?|updates|news)\b/i.test(text))
    return { text: 'Open Updates to read site announcements. Choose Mark as read after reviewing one.', tab: 'Announcements', link: 'Updates' }
  const support = /\b(support|help[\s-]?desk|site tickets?|bugs?|issues|requests?)\b|\b(?:an|the|my|report)\s+issue\b/i.test(text)
  if (support && /\b(track\w*|check|status|progress|list|view|site tickets?)\b/i.test(text))
    return { text: 'Open Site tickets and select a request to see its status, progress and linked task number when one is assigned.', tab: 'Site tickets', link: 'Site tickets' }
  if (support || /\b(report a problem|raise a ticket|create a ticket)\b/i.test(text))
    return can('helpdesk.create')
      ? { text: 'Choose Submit ticket, describe the issue and select a type. You can attach a screenshot. Review the details and confirm to get a request number.', tab: 'Create ticket', link: 'Submit ticket' }
      : { text: 'Your role can view site tickets. Ask a colleague with ticket creation access to submit a new issue for you.', tab: 'Site tickets', link: 'Site tickets' }
  const guide = guides.find(item => item.match.test(text))
  if (guide) return can(guide.permission) ? guide : { text: 'Your role needs additional access for this workflow. Ask your system administrator for access to ' + guide.link + '.' }
  if (/\b(tickets?|track|status)\b/i.test(text))
    return { text: 'Which ticket do you mean? Ask “find a pawn ticket” for a customer loan, or “track a support request” for a help desk issue.' }
  if (/^(hi|hello|hey|help|what can you do)\b/i.test(text))
    return { text: 'I can walk you through common tasks. Try “How do I find a customer?” or “How do I renew a pawn ticket?”', tab: 'Guides', link: 'Browse guides' }
  return { text: 'I don’t have a guide for that question yet. Pick a workflow in ERP Guides, or ask how to report an issue.', tab: 'Guides', link: 'ERP Guides' }
}
