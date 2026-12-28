import { build } from "esbuild";
import { readFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
await mkdir("cloud/yandex/build", {recursive:true});
await build({
  entryPoints:["cloud/yandex/handler.ts"], bundle:true, platform:"node", target:"node22",
  format:"cjs", outfile:"cloud/yandex/build/index.js",
  plugins:[{name:"inline-prompts",setup(b){
    b.onLoad({filter:/server[\\/](giga|analysis)\.ts$/},async args=>{
      let contents=await readFile(args.path,"utf8");
      for(const path of ["prompts/workout.txt","prompts/progress.txt"]) {
        const literal='readFileSync("'+path+'", "utf8")';
        contents=contents.replaceAll(literal,JSON.stringify(await readFile(resolve(path),"utf8")));
      }
      return {contents,loader:"ts"};
    });
  }}]
});
