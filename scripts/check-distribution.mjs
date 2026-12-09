import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import { digest } from '../lib/io.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'review-release-'));
try {
  const pkg=JSON.parse(await fs.readFile(path.join(root,'package.json')));
  new AdmZip(path.join(root,`dist/deepbom-review-${pkg.version}.zip`)).extractAllTo(temp);
  const provenance=JSON.parse(await fs.readFile(path.join(temp,'PROVENANCE.json')));
  for(const file of provenance.files) assert.equal(digest(await fs.readFile(path.join(temp,file.path))),file.sha256);
  const cli=path.join(temp,'bin/deepbom-review.mjs');
  const run=args=>JSON.parse(execFileSync(process.execPath,[cli,...args],{encoding:'utf8'}));
  assert.equal(run(['capabilities']).engine_version,'2.6.7');
  const clock=path.join(temp,'future-clock.mjs');
  await fs.writeFile(clock, "Date.now=()=>Date.parse('2100-01-01');\n");
  const engine=path.join(temp,'node_modules/deepbom/bin/deepbom.mjs');
  const model=path.join(root,'test/fixtures/relu.tflite');
  const bom=path.join(temp,'model.cdx.json');
  execFileSync(process.execPath,['--import',pathToFileURL(clock).href,engine,'audit',model,'--output-format','cyclonedx','-o',bom],{stdio:'pipe'});
  const verification=JSON.parse(execFileSync(process.execPath,['--import',pathToFileURL(clock).href,engine,'verify',model,'--bom',bom,'--compact'],{encoding:'utf8'}));
  assert.equal(verification.gate_result,'pass');
  const request=path.join(temp,'request.json');
  run(['prepare','--baseline',path.join(root,'test/fixtures/baseline.onnx'),'--candidate',path.join(root,'test/fixtures/candidate.onnx'),'--policy',path.join(temp,'examples/policy.json'),'--change','Distribution test','--out',request]);
  let result;
  try {run(['run',request,'--out',path.join(temp,'review.zip')]);assert.fail('Missing evaluation should hold.');}
  catch(error){assert.equal(error.status,3);result=JSON.parse(error.stdout);}
  assert.equal(run(['verify',path.join(temp,'review.zip'),'--expected-sha256',result.sha256]).integrity,'verified');
  console.log('Extracted distribution: dependency provenance, pinned engine, real review and verification passed.');
} finally {await fs.rm(temp,{recursive:true,force:true});}
