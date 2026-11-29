import { describe, expect, it } from "vitest";
import { cambiadasDesde, decidir, huella, planificar } from "../syncPlan";

describe("respaldo en la nube · decidir", () => {
  const A = '{"a":1}';
  const B = '{"a":2}';

  it("si son iguales no hace nada", () => {
    expect(decidir(A, A, undefined)).toBe("igual");
    expect(decidir(null, null, undefined)).toBe("igual");
  });

  it("nube vacía: sube lo local", () => {
    expect(decidir(A, null, undefined)).toBe("subir");
  });

  it("celular vacío: baja la nube", () => {
    expect(decidir(null, A, huella(A))).toBe("bajar");
  });

  it("primera vez en este celular: manda la nube (recuperar datos)", () => {
    expect(decidir(A, B, undefined)).toBe("bajar");
  });

  it("solo cambió el celular: sube", () => {
    expect(decidir(B, A, huella(A))).toBe("subir");
  });

  it("solo cambió la nube (otro celular): baja", () => {
    expect(decidir(A, B, huella(A))).toBe("bajar");
  });

  it("cambiaron los dos: gana este celular", () => {
    expect(decidir('{"c":3}', B, huella(A))).toBe("subir");
  });
});

describe("respaldo en la nube · plan y cambios", () => {
  it("planifica por caja", () => {
    const plan = planificar(
      { "treno:v2": "x", "treno:photos": "f" },
      { "treno:training:v1": "t", "treno:photos": "f" },
      {}
    );
    expect(plan.subir).toEqual(["treno:v2"]);
    expect(plan.bajar).toEqual(["treno:training:v1"]);
  });

  it("detecta solo lo que cambió desde la última vez", () => {
    const base = { "treno:v2": huella("x"), "treno:crews": huella("c") };
    expect(cambiadasDesde({ "treno:v2": "x", "treno:crews": "c2", "treno:photos": null }, base)).toEqual(["treno:crews"]);
  });

  it("la huella distingue textos distintos", () => {
    expect(huella("hola")).not.toBe(huella("hola "));
    expect(huella("")).toBe(huella(""));
  });
});
