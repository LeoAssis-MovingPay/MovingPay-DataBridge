import { readFileSync } from "node:fs";
import https from "node:https";

const cert = readFileSync("certs/client.pem");
const key = readFileSync("certs/client.key");

function pedir() {
  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: "api-backoffice.movingpay.com.br",
        port: 443,
        path: "/api/v3/arquivos?limit=1",
        method: "GET",
        servername: "api-backoffice.movingpay.com.br",
        headers: { Accept: "application/json", Host: "api-backoffice.movingpay.com.br" },
        cert,
        key,
      },
      (res) => {
        const headers = {};
        for (const [k, v] of Object.entries(res.headers)) {
          if (/authorization|cookie|set-cookie|token|secret/i.test(k)) continue;
          headers[k] = v;
        }
        const pedacos = [];
        res.on("data", (c) => pedacos.push(c));
        res.on("end", () => {
          console.log("status", res.statusCode);
          console.log("headers", JSON.stringify(headers));
          console.log("len", Buffer.concat(pedacos).length);
          resolve();
        });
      },
    );
    req.on("error", (erro) => {
      console.log("ERRO", erro.code ?? "", erro.message);
      resolve();
    });
    req.end();
  });
}

await pedir();
