// How charts and figure tables print their numbers. Not a client module,
// so a server page's tables can call these too.

/** A percent to one decimal: "30.7%". */
export const percent = (value: number) => `${value.toFixed(1)}%`;

/** A multiple to one decimal, as the paper prints them: "60.0x", "2.6x". */
export const multiple = (value: number) => `${value.toFixed(1)}x`;

/** "Media, video and 3D" as "Media, video & 3D", for a chart's tight labels. */
export const chartLabel = (sector: string) => sector.replace(" and ", " & ");
