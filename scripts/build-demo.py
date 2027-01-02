"""Bundle the simulator into a standalone HTML file with network access disabled."""
import argparse
import re
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
mode = parser.add_mutually_exclusive_group()
mode.add_argument('--sequences', action='store_true', help='Open the segment and local player controls')
mode.add_argument('--mix', action='store_true', help='Open the stacked Mix display with simulated Hot Cues')
mode.add_argument('--regie', action='store_true', help='Open the hybrid simulator in the live comparison view')
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
web = root / 'src/main/resources/web'
html = (web / 'index.html').read_text(encoding='utf-8')
html = html.replace('<html lang="fr">', '<html lang="fr" data-offline>')
html = html.replace('<head>', '''<head>
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src blob:">''')
html = html.replace('href="/"', 'href="#"')
html = re.sub(r'<link rel="stylesheet" href="/style.css[^"]*">', lambda _: '<style>' +
              (web / 'style.css').read_text(encoding='utf-8') + '\n#mode{display:none}</style>', html)
scripts = re.findall(r'<script src="/([a-z-]+\.js)[^"]*" defer></script>', html)
html = re.sub(r'<script src="[^"]+" defer></script>', '', html)
source = '\n'.join((web / name).read_text(encoding='utf-8') for name in scripts)
if args.mix:
    html = html.replace('lang="fr" data-offline', 'lang="fr" data-offline data-mix')
if args.regie or args.sequences:
    html = html.replace('<option value="hybrid">', '<option value="hybrid" selected>')
    button = 'seq-open' if args.sequences else 'regie-open'
    source += f"\ndocument.getElementById('{button}').click();"
output = root / 'target' / ('DJ-Link-Mix.html' if args.mix else 'DJ-Link-Sequences.html' if args.sequences else 'DJ-Link-Regie.html' if args.regie else 'DJ-Link-Simulateur.html')
output.parent.mkdir(exist_ok=True)
output.write_text(html.replace('</body>', '<script>\n' + source + '\n</script></body>'), encoding='utf-8')
print(output)
