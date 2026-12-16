// Words that get a message blocked and the account banned.
// The same list is in database.rules.json. If you change one, change both.
const blocked = [
  'fuck', 'motherfuck', 'shit', 'bullshit', 'bitch', 'cunt', 'asshole',
  'arsehole', 'bastard', 'wanker', 'slut', 'whore', 'nigger', 'nigga', 'faggot'
];

const pattern = new RegExp('(^|[^a-z])(' + blocked.join('|') + ')', 'i');
const lookalikes = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's', '!': 'i' };

export function hasBlockedWord(text) {
  const plain = text
    .toLowerCase()
    .replace(/[013457@$!]/g, char => lookalikes[char] || char)
    .replace(/([a-z])\1{2,}/g, '$1');
  return pattern.test(text) || pattern.test(plain);
}
