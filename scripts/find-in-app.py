"""Searches every file inside an app package for words that should not be there. Usage: python3 -I scripts/find-in-app.py <file.apk> <word>..."""
import re, sys, zipfile
words = [w.lower().encode() for w in sys.argv[2:]]; found = 0
with zipfile.ZipFile(sys.argv[1]) as z:
    for n in z.namelist():
        d = z.read(n).lower()
        for w in words:
            for form in (w, w.decode().encode('utf-16-le')):
                c = d.count(form)
                if c:
                    found += c; i = d.find(form); print(n, c, re.sub(rb'[^ -~]', b'.', d[max(0, i - 40):i + 60]).decode())
print('found', found); sys.exit(1 if found else 0)
