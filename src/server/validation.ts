import { z } from "zod";

const INTEGER = /^-?\d+$/;

export const withNumericStrings = <Schema extends z.ZodType>(schema: Schema) =>
  z.preprocess(
    (input: unknown) =>
      typeof input === "object" && input !== null
        ? Object.fromEntries(
            Object.entries(input).map(([key, value]) => [
              key,
              typeof value === "string" && INTEGER.test(value)
                ? Number(value)
                : value,
            ]),
          )
        : input,
    schema,
  );
