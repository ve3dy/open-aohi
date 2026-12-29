# Gates: Open AOHI verification, README, push, and Cloudflare Pages deploy

OWNS: src/**, public/**, assets/**, scripts/**, README.md, protocol_spec.md, .gitignore, .unlazy/**

Scope: Harden and verify Open AOHI against OTA/bricking bugs across protocol, transport, and UI, add a complete README, commit and push clean changes to GitHub and GitLab, and deploy live to https://openaohi.pages.dev.

- [ ] G1: Protocol, live AOC-C025 captures, and anti-brick OTA validation tests pass
  CHECK: bun run test
  EXPECT: Tests  17 passed
  EVIDENCE: pending

- [ ] G2: TypeScript typecheck passes with zero errors
  CHECK: bun run typecheck && echo TYPECHECK_OK
  EXPECT: TYPECHECK_OK
  EVIDENCE: pending

- [ ] G3: Production Vite bundle builds cleanly
  CHECK: bun run build
  EXPECT: built in
  EVIDENCE: pending

- [ ] G4: UI sources pass unslop scan including positive-control self-test
  CHECK: node .unlazy/slop-check.mjs --self-test
  EXPECT: slop scan clean
  EVIDENCE: pending

- [ ] G5: Interactive browser flows and anti-brick OTA guards pass in Brave headless with zero console errors
  CHECK: bash .unlazy/verify-flows.sh
  EXPECT: ALL_FLOWS_OK
  EVIDENCE: pending

- [ ] G6: README.md documents live URL, verified hardware, anti-brick safety, browser support, and local setup cleanly
  CHECK: node -e "const fs=require('fs');const s=fs.readFileSync('README.md','utf8');const req=['Open AOHI','openaohi.pages.dev','AOC-C025','Web Bluetooth','protocol_spec.md','phoenix-charging-190x190.gif','bun run build'];const miss=req.filter(k=>!s.includes(k));if(miss.length)throw new Error('missing: '+miss.join(', '));if(/[\u2014]/.test(s))throw new Error('em dash found');console.log('README_OK '+s.length);"
  EXPECT: README_OK
  EVIDENCE: pending

- [ ] G7: Clean git history committed and pushed to both GitHub and GitLab remotes
  CHECK: node -e "const {execSync}=require('child_process');const run=c=>execSync(c,{encoding:'utf8'}).trim();const head=run('git rev-parse HEAD');const dirty=run('git status --porcelain').split('\n').filter(l=>l&&!l.endsWith(' GATES.md'));if(dirty.length)throw new Error('dirty: '+dirty.join('; '));const gh=run('git ls-remote github refs/heads/main').split(/\s+/)[0];const gl=run('git ls-remote gitlab refs/heads/main').split(/\s+/)[0];if(gh!==head||gl!==head)throw new Error('remote mismatch '+head+' gh='+gh+' gl='+gl);console.log('PUSH_OK '+head.slice(0,7));"
  EXPECT: PUSH_OK
  EVIDENCE: pending

- [ ] G8: Live Cloudflare Pages deployment at https://openaohi.pages.dev serves Open AOHI cleanly
  CHECK: node -e "fetch('https://openaohi.pages.dev/').then(async r=>{const t=await r.text();if(r.status!==200||!t.includes('<title>Open AOHI</title>'))throw new Error('bad response '+r.status);console.log('DEPLOY_OK '+r.status+' '+t.length);})"
  EXPECT: DEPLOY_OK 200
  EVIDENCE: pending
