// A new number every time, so each test starts with a new person. No text is ever sent.
if (!output.phone) {
  output.phone = '080' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
}
