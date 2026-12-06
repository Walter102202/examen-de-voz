import { cpSync, existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

const plantilla = join(import.meta.dirname, "..", "..", "packs", "plantilla");

function rutaReal(ruta: string): string {
  if (existsSync(ruta)) return realpathSync(ruta);
  return join(rutaReal(dirname(ruta)), relative(dirname(ruta), ruta));
}

function principal(args: string[]): number {
  if (args.length !== 1 || args[0].startsWith("--")) {
    console.error("Uso: node kit/cli/init.ts <carpeta-nueva>");
    return 2;
  }
  try {
    const destino = resolve(args[0]);
    const desdePlantilla = relative(realpathSync(plantilla), rutaReal(destino));
    if (!desdePlantilla || (!isAbsolute(desdePlantilla) && desdePlantilla !== ".." && !desdePlantilla.startsWith(".." + (process.platform === "win32" ? "\\" : "/")))) {
      throw new Error("La carpeta no puede quedar dentro de la plantilla");
    }
    if (existsSync(destino) && (!statSync(destino).isDirectory() || readdirSync(destino).length)) {
      throw new Error("El destino no es una carpeta vacia");
    }
    cpSync(plantilla, destino, { recursive: true, force: false, errorOnExist: true });
    console.log("Plantilla copiada a " + destino);
    console.log("Sigue las instrucciones de " + join(destino, "README.md"));
    return 0;
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
}
if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) process.exitCode = principal(process.argv.slice(2));
