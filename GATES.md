# Gates: Open AOHI verification, README, push, and Cloudflare Pages deploy

OWNS: src/**, public/**, assets/**, scripts/**, README.md, protocol_spec.md, .gitignore, .unlazy/**

Scope: Harden and verify Open AOHI against OTA/bricking bugs across protocol, transport, and UI, add a complete README, commit and push clean changes to GitHub and GitLab, and deploy live to https://openaohi.pages.dev.

- [x] G1: Protocol, live AOC-C025 captures, and anti-brick OTA validation tests pass
  CHECK: bun run test
  EXPECT: Tests  17 passed
  EVIDENCE: automatic-evidence=v1; definition-sha256=892bfa44afa208ef35c54565882e1992e30e85455b33b2004b4ce86164b90b44; exit=0; EXPECT=matched; output-sha256=6d295c46283d50fc89df861acb546ede93ac85aefffc8c2e99a9d8eccd5fefca; output-bytes=310; shell=/bin/sh; cwd=/run/media/veedy/PNY 4TB SSD/Projects/open-aohi; path=aa76ca9b5bba/19 entries

- [x] G2: TypeScript typecheck passes with zero errors
  CHECK: bun run typecheck && echo TYPECHECK_OK
  EXPECT: TYPECHECK_OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=ed716fd294d04fcfb21790af37bdb425c862bd013269f5ee0aa740663cca612e; exit=0; EXPECT=matched; output-sha256=ceb09fe715e281bafe01d301c7497ea620777abde262fe0f72b0ab57de279cee; output-bytes=29; shell=/bin/sh; cwd=/run/media/veedy/PNY 4TB SSD/Projects/open-aohi; path=aa76ca9b5bba/19 entries

- [x] G3: Production Vite bundle builds cleanly
  CHECK: bun run build
  EXPECT: built in
  EVIDENCE: automatic-evidence=v1; definition-sha256=3a57051b8efcdfb1a56413bdc169d4046ad3585e620e8372816707771d22f1b7; exit=0; EXPECT=matched; output-sha256=d771a3bd8102353528081d8e2162f157fd976aa2fb3b14fc8fb26fd9afe20d4c; output-bytes=993; shell=/bin/sh; cwd=/run/media/veedy/PNY 4TB SSD/Projects/open-aohi; path=aa76ca9b5bba/19 entries

- [x] G4: UI sources pass unslop scan including positive-control self-test
  CHECK: node .unlazy/slop-check.mjs --self-test
  EXPECT: slop scan clean
  EVIDENCE: automatic-evidence=v1; definition-sha256=a25db0e715f877d38a7e3165ecc85d9ca61555a1c2d42011ddce3721a3c1f1f8; exit=0; EXPECT=matched; output-sha256=3eb042e127413ea6e60c9852493932b0f12458347628af29fca366a3bb74cfa7; output-bytes=62; shell=/bin/sh; cwd=/run/media/veedy/PNY 4TB SSD/Projects/open-aohi; path=aa76ca9b5bba/19 entries

- [x] G5: Interactive browser flows and anti-brick OTA guards pass in Brave headless with zero console errors
  CHECK: bash .unlazy/verify-flows.sh
  EXPECT: ALL_FLOWS_OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=86b1eb0fbed6e0c985980b6d2838e952c55c05eb033f23127f7fa1dcfa3da678; exit=0; EXPECT=matched; output-sha256=5325b725609d4bb0f7e701bb849d0ea9a90444bca713e0f397cc2096d4ab8732; output-bytes=657; shell=/bin/sh; cwd=/run/media/veedy/PNY 4TB SSD/Projects/open-aohi; path=aa76ca9b5bba/19 entries

- [x] G6: README.md documents live URL, verified hardware, anti-brick safety, browser support, and local setup cleanly
  CHECK: node -e "const fs=require('fs');const s=fs.readFileSync('README.md','utf8');const req=['Open AOHI','openaohi.pages.dev','AOC-C025','Web Bluetooth','protocol_spec.md','phoenix-charging-190x190.gif','bun run build'];const miss=req.filter(k=>!s.includes(k));if(miss.length)throw new Error('missing: '+miss.join(', '));if(/[\u2014]/.test(s))throw new Error('em dash found');console.log('README_OK '+s.length);"
  EXPECT: README_OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=1306920d6467bf30d925d7ce63d9be70784af646295b09f5fb228b159effbbf3; exit=0; EXPECT=matched; output-sha256=9a22475061e45c5b08f136dbea8967797033f7ec8b8b5c44d5942e65686ac812; output-bytes=15; shell=/bin/sh; cwd=/run/media/veedy/PNY 4TB SSD/Projects/open-aohi; path=aa76ca9b5bba/19 entries

- [x] G7: Clean git history committed and pushed to both GitHub and GitLab remotes
  CHECK: node -e "const {execSync}=require('child_process');const run=c=>execSync(c,{encoding:'utf8'}).trim();const head=run('git rev-parse HEAD');const dirty=run('git status --porcelain').split('\n').filter(l=>l&&!l.endsWith(' GATES.md'));if(dirty.length)throw new Error('dirty: '+dirty.join('; '));const gh=run('git ls-remote github refs/heads/main').split(/\s+/)[0];const gl=run('git ls-remote gitlab refs/heads/main').split(/\s+/)[0];if(gh!==head||gl!==head)throw new Error('remote mismatch '+head+' gh='+gh+' gl='+gl);console.log('PUSH_OK '+head.slice(0,7));"
  EXPECT: PUSH_OK
  EVIDENCE: automatic-evidence=v1; definition-sha256=d1927583b33e20d9fa908f99ac39eef47d4dac37452ceb3375decf6ccb82da09; exit=0; EXPECT=matched; output-sha256=8994574968d7d1dc6822b1c1c41fa91ee7c24f36c04e1fe0ee06f08d4abdc4a9; output-bytes=16; shell=/bin/sh; cwd=/run/media/veedy/PNY 4TB SSD/Projects/open-aohi; path=aa76ca9b5bba/19 entries

- [x] G8: Live Cloudflare Pages deployment at https://openaohi.pages.dev serves Open AOHI cleanly
  CHECK: node -e "fetch('https://openaohi.pages.dev/').then(async r=>{const t=await r.text();if(r.status!==200||!t.includes('<title>Open AOHI</title>'))throw new Error('bad response '+r.status);console.log('DEPLOY_OK '+r.status+' '+t.length);})"
  EXPECT: DEPLOY_OK 200
  EVIDENCE: automatic-evidence=v1; definition-sha256=9b6a7211ed17bf9b0bb5cf02b2f5cbb59419a29e55ad0f9af4be35bb8282f20c; exit=0; EXPECT=matched; output-sha256=4ece2bd2f8b62da304ddbf2ec0b5ead7442aa7aadb4f2473579663d326c0f311; output-bytes=18; shell=/bin/sh; cwd=/run/media/veedy/PNY 4TB SSD/Projects/open-aohi; path=aa76ca9b5bba/19 entries
