import { writeFileSync } from 'node:fs'
import { appOrigin } from '../room/origin.mjs'

const origin = appOrigin(process.env.APP_ORIGIN)
writeFileSync(
  process.argv[2],
  `package top.visail.flat;
final class Flavor {
  static final String ORIGIN = ${JSON.stringify(origin)};
  static boolean inspect(Main m, android.content.Intent i){return false;}
  static void ready(Main m, String screen) {}
}
`,
  { flag: 'wx' },
)
