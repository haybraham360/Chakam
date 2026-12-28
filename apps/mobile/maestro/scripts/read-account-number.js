// "Customers pay to 9 0 1 …, Bank, Shop" becomes "901…"
output.accountNumber = maestro.copiedText.match(/(\d ){9}\d/)[0].replace(/ /g, '');
