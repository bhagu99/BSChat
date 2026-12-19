# Checks every key of the BSChat pages: the character wvkbd's "latin" keymap
# produces for (key code, forced modifier) against the label drawn on the key.
import re,sys
km=open(sys.argv[1]+'/keymap.bschat.h',encoding='utf8').read()
first=km.split('xkb_keymap')[1]
codes={m.group(1):int(m.group(2)) for m in re.finditer(r'<(\w+)>\s*=\s*(\d+);',first)}
syms={}
for m in re.finditer(r'key <(\w+)>\s*\{\s*(?:type[^,]*,\s*)?(?:symbols\[Group1\]\s*=\s*)?\[([^\]]*)\]',first):
    syms[m.group(1)]=[x.strip() for x in m.group(2).split(',')]
bycode={v:k for k,v in codes.items()}
ev=dict(KEY_ESC=1,KEY_MINUS=12,KEY_EQUAL=13,KEY_BACKSPACE=14,KEY_TAB=15,KEY_LEFTBRACE=26,KEY_RIGHTBRACE=27,KEY_ENTER=28,KEY_SEMICOLON=39,KEY_APOSTROPHE=40,KEY_GRAVE=41,KEY_BACKSLASH=43,KEY_COMMA=51,KEY_DOT=52,KEY_SLASH=53,KEY_SPACE=57)
for i,c in enumerate('1234567890'): ev['KEY_'+c]=2+i
for i,c in enumerate('QWERTYUIOP'): ev['KEY_'+c]=16+i
for i,c in enumerate('ASDFGHJKL'): ev['KEY_'+c]=30+i
for i,c in enumerate('ZXCVBNM'): ev['KEY_'+c]=44+i
names={'exclam':'!','at':'@','numbersign':'#','dollar':'$','percent':'%','asciicircum':'^','ampersand':'&','asterisk':'*','parenleft':'(','parenright':')','minus':'-','underscore':'_','equal':'=','plus':'+','bracketleft':'[','braceleft':'{','bracketright':']','braceright':'}','semicolon':';','colon':':','apostrophe':"'",'quotedbl':'"','grave':'`','asciitilde':'~','backslash':'\\','bar':'|','comma':',','period':'.','question':'?','slash':'/','greater':'>','less':'<','space':' ','Return':'↵','BackSpace':'⌫'}
lay=open(sys.argv[1]+'/layout.bschat.h',encoding='utf8').read()
bad=0;n=0
for arr in ['keys_simple','keys_special']:
    body=lay[lay.index('static struct key %s[] = {'%arr):]; body=body[:body.index('\n};')]
    for m in re.finditer(r'\{"((?:[^"\\]|\\.)*)", "((?:[^"\\]|\\.)*)", [\d.]+, Code, (KEY_\w+)(?:, (?:0|&layouts\[\w+\])(?:, (\w+))?)?',body):
        label,shl,key,mod=m.group(1).replace('\\\\','\\').replace('\\"','"'),m.group(2).replace('\\\\','\\').replace('\\"','"'),m.group(3),m.group(4)
        s=syms[bycode[ev[key]+8]]
        def ch(level):
            x=s[level] if level<len(s) else s[0]
            return names.get(x,x)
        got=ch({None:0,'Shift':1,'AltGr':2}[mod])
        exp=label if label else ' '
        ok = got==exp
        # with the shift key held, a key without a forced modifier gives level 2
        extra=''
        if mod is None and key not in('KEY_SPACE','KEY_ENTER','KEY_BACKSPACE'):
            g2=ch(1); e2=shl if shl else ' '
            if g2!=e2: extra=f'  [with shift: types {g2!r}, key shows {e2!r}]'
        n+=1
        if not ok or extra: bad+= (not ok); print(('OK  ' if ok else 'BAD ')+f'{arr[5:]:8} key {exp!r:6} sends {key}{"+"+mod if mod else ""} -> types {got!r}{extra}')
body=lay[lay.index('static struct key keys_devanagari[] = {'):]; body=body[:body.index('\n};')]
for m in re.finditer(r'\{"((?:[^"\\]|\\.)*)", "((?:[^"\\]|\\.)*)", [\d.]+, Copy, 0x([0-9a-f]+), 0, 0x([0-9a-f]+)\}',body):
    l1,l2=[x.replace('\\"','"').replace('\\\\','\\') for x in (m.group(1),m.group(2))]
    n+=1
    if l1!=chr(int(m.group(3),16)) or l2!=chr(int(m.group(4),16)): bad+=1; print('BAD devanagari',l1,l2,m.group(3),m.group(4))
print(n,'keys checked,',bad,'wrong')
sys.exit(1 if bad else 0)
