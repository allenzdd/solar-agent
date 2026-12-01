import json

d = json.load(open(r'C:\Users\z00492671\Documents\ChatGPT\光伏Agent\wechat-native\tools\raw\h5-xy-styles.json'))
keep = ['.xy-hero', '.xy-hero .orb', '.xy-hero .hi', '.xy-hero .sub', '.xy-sug',
        '.xy-sug-copy strong', '.xy-sug-copy span', '.xy-sug-icon',
        '.xy-sug-icon[data-tone="amber"]', '.xy-sug-icon[data-tone="mint"]', '.xy-sug-icon[data-tone="violet"]',
        '.xy-input-wrap', '#xy-input', '#xy-send', '.xy-top .ti', '#xy-history-open',
        '.xy-welcome-switch', '#xy-questions-tab', '#xy-refresh', '.xy-sugs', '.xy-chat', '.xy-intro', '.xy-bottom']
skip = ('none', 'normal', '0px', 'auto', 'rgba(0, 0, 0, 0)', '0px none rgb(0, 0, 0)', 'medium none rgb(0, 0, 0)')
for k in keep:
    v = d['styles'].get(k)
    if not v:
        print(k, 'MISSING')
        continue
    print('==', k)
    for p, val in v.items():
        if val and val not in skip:
            print('   ', p, '=', val)
print()
for k, v in d['bubbles'].items():
    print('==', k)
    if not v:
        continue
    for p, val in v.items():
        if val and val not in skip:
            print('   ', p, '=', val)
