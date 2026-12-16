const ts=require('typescript'),fs=require('fs'),path=require('path'),os=require('os'),cp=require('child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bazariyaa-grocery-'));
try{
 const src=path.resolve(__dirname,'../lib/grocery');
 for(const file of fs.readdirSync(src).filter(f=>f.endsWith('.ts'))){const r=ts.transpileModule(fs.readFileSync(path.join(src,file),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});if(r.diagnostics?.length)throw Error(file+': '+r.diagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,' ')).join('; '));fs.writeFileSync(path.join(dir,file.replace(/\.ts$/,'.js')),r.outputText);}
 cp.execFileSync(process.execPath,[path.join(__dirname,'grocery-regression.cjs'),dir],{stdio:'inherit'});
}finally{fs.rmSync(dir,{recursive:true,force:true});}
