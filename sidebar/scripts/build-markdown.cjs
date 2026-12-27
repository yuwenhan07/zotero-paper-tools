const fs=require('node:fs');
const path=require('node:path');
const esbuild=require('esbuild');
const root=path.resolve(__dirname,'..'),content=path.join(root,'addon/chrome/content');
esbuild.buildSync({entryPoints:[path.join(root,'src/markdown.cjs')],bundle:true,platform:'browser',format:'iife',globalName:'ZoteroChatMarkdown',target:'firefox140',outfile:path.join(content,'markdown.js'),minify:true,legalComments:'eof',footer:{js:"if(typeof _zoteroChatScope!=='undefined') _zoteroChatScope.ZoteroChatMarkdown=ZoteroChatMarkdown;"}});
const mathDir=path.join(content,'katex');fs.mkdirSync(mathDir,{recursive:true});
fs.copyFileSync(path.join(root,'node_modules/katex/dist/katex.min.css'),path.join(mathDir,'katex.min.css'));
fs.cpSync(path.join(root,'node_modules/katex/dist/fonts'),path.join(mathDir,'fonts'),{recursive:true});
const licenses=path.join(content,'licenses');fs.mkdirSync(licenses,{recursive:true});
const packages=new Set();
function dependencies(pkg){if(packages.has(pkg))return;packages.add(pkg);const meta=require(path.join(root,'node_modules',pkg,'package.json'));for(const child of Object.keys(meta.dependencies||{}))dependencies(child)}
for(const pkg of ['markdown-it','markdown-it-texmath','katex'])dependencies(pkg);
for(const pkg of packages) {
  const base=path.join(root,'node_modules',pkg);
  const name=['LICENSE','LICENSE.txt','license.txt'].find(n=>fs.existsSync(path.join(base,n)));
  if(name)fs.copyFileSync(path.join(base,name),path.join(licenses,`${pkg.replaceAll('/','-')}.txt`));
}
