import { randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
const password = (await new Promise((resolve, reject) => {
  let data = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", chunk => { data += chunk; if (data.length > 4096) reject(new Error("Senha longa demais")); });
  process.stdin.on("end", () => resolve(data.replace(/[\r\n]+$/, "")));
  process.stdin.on("error", reject);
})).replace(/[\r\n]+$/, "");
if (password.length < 14 || Buffer.byteLength(password, "utf8") > 1024) {
  console.error("Use uma senha com pelo menos 14 caracteres (máximo 1024 bytes)."); process.exit(1);
}
const salt = randomBytes(16);
const key = await promisify(scrypt)(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
console.log(`scrypt$32768$8$1$${salt.toString("base64url")}$${Buffer.from(key).toString("base64url")}`);
