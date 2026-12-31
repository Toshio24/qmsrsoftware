// The built-in PDF fonts print "≤ 5 Ω" as "d 5 ©", which changes what a
// specification says. DejaVu covers Greek, maths, units and arrows.
import "server-only";
import path from "node:path";
import { Font } from "@react-pdf/renderer";

const file = (name: string) => path.join(process.cwd(), "src/lib/server/exports/fonts", name);

Font.register({
  family: "DejaVu",
  fonts: [{ src: file("DejaVuSans.ttf") }, { src: file("DejaVuSans-Bold.ttf"), fontWeight: 700 }],
});
Font.register({ family: "DejaVu Mono", src: file("DejaVuSansMono.ttf") });
// Whole words, except ones too long for any column.
Font.registerHyphenationCallback((word) => (word.length > 24 ? (word.match(/.{1,12}/g) ?? [word]) : [word]));
