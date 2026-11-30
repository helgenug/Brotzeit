'use strict';

const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const nodemailer = require('nodemailer');
let handler;

function anfrage(felder, datei) {
  const boundary = '----brotzeit-test-boundary';
  const teile = [];
  for (const [name, value] of Object.entries(felder)) {
    teile.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  if (datei) {
    teile.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="lebenslauf"; filename="${datei.name}"\r\nContent-Type: ${datei.type}\r\n\r\n`));
    teile.push(datei.content);
    teile.push(Buffer.from('\r\n'));
  }
  teile.push(Buffer.from(`--${boundary}--\r\n`));
  const req = Readable.from(Buffer.concat(teile));
  req.method = 'POST';
  req.headers = { 'content-type': `multipart/form-data; boundary=${boundary}` };
  return req;
}

function antwort() {
  return {
    statusCode: 200,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; return this; },
    end(body) { this.body = body; return this; }
  };
}

async function senden(felder, datei) {
  const res = antwort();
  await handler(anfrage(felder, datei), res);
  return { status: res.statusCode, body: JSON.parse(res.body) };
}

(async () => {
  process.env.SMTP_USER = 'info@brotzeit-rostock.de';
  process.env.SMTP_PASSWORD = 'test-passwort';
  const mails = [];
  nodemailer.createTransport = () => ({ sendMail: async (nachricht) => { mails.push(nachricht); } });
  handler = require('../api/formular');

  const basis = { formular_gestartet: String(Date.now() - 3000), website: '' };
  let ergebnis = await senden({ ...basis, formular_typ: 'kontakt', name: 'Ada', email: 'ada@example.com', betreff: 'Frage', nachricht: 'Hallo' });
  assert.equal(ergebnis.status, 200);
  assert.equal(mails[0].to, 'info@brotzeit-rostock.de');
  assert.equal(mails[0].replyTo, 'ada@example.com');

  ergebnis = await senden({ ...basis, formular_typ: 'bewerbung', name: 'Max', email: 'max@example.com', stelle: 'Bäcker', nachricht: '' }, { name: 'lebenslauf.pdf', type: 'application/pdf', content: Buffer.from('PDF-Test') });
  assert.equal(ergebnis.status, 200);
  assert.equal(mails[1].attachments[0].filename, 'lebenslauf.pdf');

  ergebnis = await senden({ ...basis, formular_typ: 'torte', name: 'Mia', email: 'mia@example.com', anlass: 'Hochzeit', datum: '2026-09-20', personen: '30', nachricht: 'Mit Beeren' });
  assert.equal(ergebnis.status, 200);
  assert.match(mails[2].subject, /Tortenanfrage: Hochzeit/);
  assert.match(mails[2].text, /Personenzahl: 30/);

  ergebnis = await senden({ ...basis, formular_typ: 'sushi', name: 'Tom', email: 'tom@example.com', datum: '2026-09-15', stueckzahl: '40', nachricht: 'Bitte vegetarisch' });
  assert.equal(ergebnis.status, 200);
  assert.match(mails[3].subject, /Bäcker-Sushi-Anfrage/);
  assert.match(mails[3].text, /Stückzahl: 40/);

  ergebnis = await senden({ ...basis, formular_typ: 'canapes', name: 'Lea', email: 'lea@example.com', datum: '2026-09-18', stueckzahl: '45', nachricht: 'Vegetarisch und ohne Nüsse' });
  assert.equal(ergebnis.status, 200);
  assert.match(mails[4].subject, /Canapé-Anfrage/);
  assert.match(mails[4].text, /Wunschtermin: 2026-09-18/);
  assert.match(mails[4].text, /Stückzahl: 45/);
  assert.match(mails[4].text, /Vegetarisch und ohne Nüsse/);

  // Cupcakes & Petitfours teilen sich das Torten-Formular (Anlass "Cupcakes") —
  // dort gilt die 40-Stück-Regel statt der 15-Personen-Regel, und die E-Mail
  // beschriftet das Feld entsprechend als "Stückzahl" statt "Personenzahl".
  ergebnis = await senden({ ...basis, formular_typ: 'torte', name: 'Nina', email: 'nina@example.com', anlass: 'Cupcakes', datum: '2026-09-22', personen: '50', nachricht: 'Bitte bunt gemischt' });
  assert.equal(ergebnis.status, 200);
  assert.match(mails[5].text, /Stückzahl: 50/);

  // Mindestmengen: zu geringe Werte werden serverseitig abgelehnt (422),
  // unabhängig von der clientseitigen Prüfung in shared.js.
  ergebnis = await senden({ ...basis, formular_typ: 'torte', name: 'Ben', email: 'ben@example.com', anlass: 'Geburtstag', datum: '2026-09-25', personen: '10', nachricht: 'Zu wenig Personen' });
  assert.equal(ergebnis.status, 422);

  // Seit 2026-11-30: Torten online höchstens für 30 Personen (Cupcakes ohne Obergrenze).
  ergebnis = await senden({ ...basis, formular_typ: 'torte', name: 'Ben', email: 'ben@example.com', anlass: 'Hochzeit', datum: '2026-09-25', personen: '31', nachricht: 'Zu viele Personen' });
  assert.equal(ergebnis.status, 422);
  ergebnis = await senden({ ...basis, formular_typ: 'kontakt', name: 'Ben', email: 'ben@example.com', betreff: 'Torte bestellen', menge: '31', nachricht: 'Zu viele Personen' });
  assert.equal(ergebnis.status, 422);

  ergebnis = await senden({ ...basis, formular_typ: 'torte', name: 'Ben', email: 'ben@example.com', anlass: 'Cupcakes', datum: '2026-09-25', personen: '20', nachricht: 'Zu wenig Stück' });
  assert.equal(ergebnis.status, 422);

  ergebnis = await senden({ ...basis, formular_typ: 'sushi', name: 'Timo', email: 'timo@example.com', datum: '2026-09-19', stueckzahl: '20', nachricht: 'Zu wenig Stück' });
  assert.equal(ergebnis.status, 422);

  ergebnis = await senden({ ...basis, formular_typ: 'canapes', name: 'Sara', email: 'sara@example.com', datum: '2026-09-19', stueckzahl: '20', nachricht: 'Zu wenig Stück' });
  assert.equal(ergebnis.status, 422);

  // kontakt.html: seit 2026-09-28 hat das Betreff-Dropdown ebenfalls
  // Torte/Cupcakes/Canapés/Bäcker-Sushi mit denselben Mindestmengen wie die
  // eigenen Anfrageseiten, geprüft über das neue Feld "menge".
  ergebnis = await senden({ ...basis, formular_typ: 'kontakt', name: 'Jule', email: 'jule@example.com', betreff: 'Torte bestellen', menge: '20', nachricht: 'Geburtstagstorte' });
  assert.equal(ergebnis.status, 200);
  assert.match(mails[6].text, /Personenzahl: 20/);

  ergebnis = await senden({ ...basis, formular_typ: 'kontakt', name: 'Finn', email: 'finn@example.com', betreff: 'Cupcakes & Petit Fours bestellen', menge: '50', nachricht: 'Für eine Feier' });
  assert.equal(ergebnis.status, 200);
  assert.match(mails[7].text, /Stückzahl: 50/);

  ergebnis = await senden({ ...basis, formular_typ: 'kontakt', name: 'Kim', email: 'kim@example.com', betreff: 'Canapés bestellen', menge: '10', nachricht: 'Zu wenig Stück' });
  assert.equal(ergebnis.status, 422);

  ergebnis = await senden({ ...basis, formular_typ: 'kontakt', name: 'Kim', email: 'kim@example.com', betreff: 'Torte bestellen', menge: '5', nachricht: 'Zu wenig Personen' });
  assert.equal(ergebnis.status, 422);

  // Betreffs ohne Mindestmenge (Allgemeine Anfrage, Tisch reservieren,
  // Sonstiges) bleiben unabhängig vom Mengenfeld unbeschränkt.
  ergebnis = await senden({ ...basis, formular_typ: 'kontakt', name: 'Otto', email: 'otto@example.com', betreff: 'Allgemeine Anfrage', nachricht: 'Habt ihr glutenfreies Brot?' });
  assert.equal(ergebnis.status, 200);
  assert.doesNotMatch(mails[8].text, /Personenzahl:|Stückzahl:/);

  ergebnis = await senden({ ...basis, formular_typ: 'kontakt', name: '', email: 'falsch', nachricht: '' });
  assert.equal(ergebnis.status, 422);

  ergebnis = await senden({ ...basis, website: 'spam', formular_typ: 'kontakt' });
  assert.equal(ergebnis.status, 200);
  assert.equal(mails.length, 9);

  console.log('17 Formular-Tests bestanden.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
