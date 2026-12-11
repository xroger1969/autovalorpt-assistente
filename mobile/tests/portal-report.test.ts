import assert from 'node:assert/strict';
import test from 'node:test';
import { isOfficialPortalUrl, reportNavigationAction, revealPortalReportScript } from '../src/portal-report.ts';

test('report stays on the HTTPS portal and requires a user action for external navigation', () => {
  assert.equal(isOfficialPortalUrl('https://eletrigo.pt/?viatura=ID8Q1n7N'), true);
  assert.equal(isOfficialPortalUrl('https://www.eletrigo.pt/privacidade'), true);
  for (const url of ['https://eletrigo.pt.evil.test', 'http://eletrigo.pt/', 'https://x@eletrigo.pt/', 'https://eletrigo.pt:444/', 'file:///tmp/a', 'javascript:alert(1)']) {
    assert.equal(isOfficialPortalUrl(url), false);
    assert.notEqual(reportNavigationAction({url}), 'allow');
  }
  assert.equal(reportNavigationAction({url:'https://wa.me/351965637736'}), 'block');
  assert.equal(reportNavigationAction({url:'https://wa.me/351965637736',navigationType:'click',isTopFrame:true}), 'confirm-external');
  assert.equal(reportNavigationAction({url:'https://wa.me/351965637736',navigationType:'click',isTopFrame:false}), 'block');
  assert.equal(reportNavigationAction({url:'https://wa.me/351965637736',newWindow:true}), 'confirm-external');
  assert.equal(reportNavigationAction({url:'javascript:alert(1)',newWindow:true}), 'block');
});

test('report presentation script validates the listing and never submits or fabricates a receipt', () => {
  assert.throws(() => revealPortalReportScript('</script><script>bad()</script>'));
  const script = revealPortalReportScript('ID8Q1n7N');
  assert.match(script, /getElementById\('report-reason'\)/);
  assert.match(script, /details\.open = true/);
  assert.doesNotMatch(script, /fetch\(|\.submit\(|requestSubmit\(|XMLHttpRequest|accepted|reference|Authorization/);
});
