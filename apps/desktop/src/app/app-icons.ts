import { registerIcons } from "@unicron/ui"

/*
 * Three drawings Lockdown uses that Unicron's curated set doesn't hold, from
 * the same family as the rest: Material Symbols Rounded, weight 400
 * (@material-symbols/svg-400 0.51.0, Apache-2.0, see NOTICE), scaled from
 * Material's 960 grid onto the Icon component's 32 as Unicron's own build
 * does. The names keep their Carbon spelling, as Unicron's do.
 *
 *   star--filled   a favorite, as a mark and as the pressed star
 *   data-backup    Settings → Backups
 *   key            Logins, in the sidebar and the lists
 *
 * Imported once by each entry (apps/desktop/src/main.tsx, apps/web/src/main.tsx,
 * design/capture/src/app-main.tsx) before the first render.
 */
registerIcons({
  "star--filled": '<g transform="matrix(.0333333 0 0 .0333333 0 32)"><path d="M480-269 294-157q-8 5-17 4.5t-16-5.5q-7-5-10.5-13t-1.5-18l49-212-164-143q-8-7-9.5-15.5t.5-16.5q2-8 9-13.5t17-6.5l217-19 84-200q4-9 12-13.5t16-4.5q8 0 16 4.5t12 13.5l84 200 217 19q10 1 17 6.5t9 13.5q2 8 .5 16.5T826-544L662-401l49 212q2 10-1.5 18T699-158q-7 5-16 5.5t-17-4.5L480-269Z"/></g>',
  "data-backup":
    '<g transform="matrix(.0333333 0 0 .0333333 0 32)"><path d="M480-120q-143 0-245.5-95.5T121-451q-1-12 7.5-21t21.38-9q12.12 0 20.62 8.5Q179-464 181-451q11 115 96 193t203 78q125.36 0 212.68-87.32Q780-354.64 780-480q0-125.36-87.32-212.68Q605.36-780 480-780q-69 0-129 30.5T246-667h74q12.75 0 21.38 8.68 8.62 8.67 8.62 21.5 0 12.82-8.62 21.32-8.63 8.5-21.38 8.5H172q-12.75 0-21.37-8.63Q142-624.25 142-637v-148q0-12.75 8.68-21.38 8.67-8.62 21.5-8.62 12.82 0 21.32 8.62 8.5 8.63 8.5 21.38v76q53-62 125.22-96.5Q399.43-840 480-840q75 0 140.5 28.5t114 77q48.5 48.5 77 114T840-480q0 75-28.5 140.5t-77 114q-48.5 48.5-114 77T480-120Zm-.04-285Q449-405 427-427.04q-22-22.05-22-53Q405-511 427.04-533q22.05-22 53-22Q511-555 533-532.96q22 22.05 22 53Q555-449 532.96-427q-22.05 22-53 22Z"/></g>',
  key: '<g transform="matrix(.0333333 0 0 .0333333 0 32)"><path d="M232-432q-20-20-20-48t20-48q20-20 48-20t48 20q20 20 20 48t-20 48q-20 20-48 20t-48-20Zm48 192q-100 0-170-70T40-480q0-100 70-170t170-70q72 0 126 34t85 103h344q6 0 11 2t10 7l82 82q5 5 7 10.5t2 11.5q0 6-2.5 11t-7.5 10L812-334q-4 4-9 6t-10 2q-5 0-9.5-1t-9.5-4l-69-50-70 51q-4 3-8.5 4t-9.5 1q-5 0-9.5-1.5T599-331l-57-46h-51q-25 60-78.5 98.5T280-240Zm0-60q58 0 107-38.5t63-98.5h114l54 45q-1 0 0 0h.5-.5l88-63 82 62h-.5.5l85-79 .5.5-.5-.5h.5-.5l-51-51H450q-12-56-60-96.5T280-660q-75 0-127.5 52.5T100-480q0 75 52.5 127.5T280-300Z"/></g>',
})

declare module "@unicron/ui" {
  interface UnicronIconRegistry {
    "star--filled": true
    "data-backup": true
    key: true
  }
}
