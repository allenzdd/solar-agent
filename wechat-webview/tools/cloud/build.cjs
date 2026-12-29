// Local check by default. Only explicit preview/upload commands use WeChat credentials.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ci = require('miniprogram-ci');
const projectPath = path.resolve(__dirname, '../..');
const config = require('../../project.config.json');
const output = path.resolve(__dirname, '../out');
const [mode = 'check', version] = process.argv.slice(2);

async function main() {
  assert.ok(['check', 'preview', 'upload'].includes(mode), 'Use check, preview or upload');
  assert.equal(config.libVersion, '2.33.0');
  assert.equal(config.miniprogramRoot, 'miniprogram/');
  const page = path.join(projectPath, config.miniprogramRoot, 'pages/monitor/index');
  assert.equal(fs.readFileSync(page + '.wxml', 'utf8').trim().replace(/>\s+</g, '><'),
    '<web-view src="https://fssolarhw.online/wechat/index.html"></web-view><blank></blank>');
  assert.equal(require(page + '.json').usingComponents.blank, '/components/blank/blank');
  const options = { appid: config.appid, type: 'miniProgram', projectPath, ignores: ['tools/**/*'] };
  const params = { setting: config.setting, threads: 1 };
  fs.mkdirSync(output, { recursive: true });
  if (mode === 'check') {
    // CIProject requires a non-empty field even for a local compile with built-in attributes.
    const project = new ci.Project({ ...options, privateKey: 'local-compile-only' });
    project.attr = async () => ci.DefaultProjectAttr;
    const files = await ci.getCompiledResult({ ...params, project }, path.join(output, 'local-check.zip'));
    for (const name of ['app.js', 'app.json', 'pages/monitor/index.wxml', 'components/blank/blank.js']) {
      assert.ok(Object.hasOwn(files, name), 'Missing ' + name);
    }
    console.log('Local compile passed with default attributes. No account verification or upload.');
    return;
  }
  const privateKeyPath = process.env.SOLAR_WECHAT_KEY_PATH;
  assert.ok(privateKeyPath && path.isAbsolute(privateKeyPath) && fs.statSync(privateKeyPath).isFile(),
    'Set SOLAR_WECHAT_KEY_PATH to an external WeChat CI key file');
  assert.ok(!fs.realpathSync(privateKeyPath).startsWith(path.resolve(projectPath, '..') + path.sep),
    'Keep the key outside the repository');
  assert.match(version || '', /^\d+\.\d+\.\d+$/, 'Specify an explicit version');
  const project = new ci.Project({ ...options, privateKeyPath });
  if (mode === 'preview') {
    await ci.preview({ ...params, project, version, qrcodeFormat: 'image',
      qrcodeOutputDest: path.join(output, 'preview.png') });
  } else {
    await ci.upload({ ...params, project, version, desc: '光储电站 web-view' });
  }
}
main().then(() => process.exit(0), err => {
  console.error(mode === 'check' || err.code === 'ERR_ASSERTION' ? err.message : 'WeChat CI operation failed');
  process.exit(1);
});
