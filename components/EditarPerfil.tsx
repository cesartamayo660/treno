"use client";

import React, { useEffect, useState } from "react";
import { ACTIVITY_FACTORS, ActivityLevel, BodyProfileInput, GoalType } from "@/lib/bodyMetrics";
import { GYMS_LIST } from "@/lib/freshUser";
import { useTreno } from "@/lib/store";
import { Sheet, SheetHeader } from "@/components/ui";

const DIAS = [
  { id: 1, corto: "L", nombre: "Lun" },
  { id: 2, corto: "M", nombre: "Mar" },
  { id: 3, corto: "X", nombre: "Mié" },
  { id: 4, corto: "J", nombre: "Jue" },
  { id: 5, corto: "V", nombre: "Vie" },
  { id: 6, corto: "S", nombre: "Sáb" },
  { id: 7, corto: "D", nombre: "Dom" },
];

const OBJETIVOS: { id: GoalType; titulo: string }[] = [
  { id: "volumen", titulo: "Ganar masa" },
  { id: "definicion", titulo: "Perder grasa" },
  { id: "recomposicion", titulo: "Recomposición" },
  { id: "fuerza", titulo: "Ganar fuerza" },
];

const ACTIVIDADES: ActivityLevel[] = ["ligero", "moderado", "alto"];

/** Campo numérico: se guarda como texto para poder borrar y reescribir sin saltos. */
function Campo({
  label,
  unidad,
  valor,
  onChange,
  paso = 1,
  opcional,
}: {
  label: string;
  unidad: string;
  valor: string;
  onChange: (v: string) => void;
  paso?: number;
  opcional?: boolean;
}) {
  return (
    <label className="block rounded-2xl border border-white/10 bg-white/[0.045] px-3.5 py-2.5 transition focus-within:border-accent/60">
      <span className="flex items-center justify-between text-xs font-medium text-white/55">
        <span>{label}</span>
        {opcional && <span className="text-white/30">Opcional</span>}
      </span>
      <span className="mt-1 flex items-baseline gap-2">
        <input
          type="number"
          inputMode="decimal"
          step={paso}
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          className="num w-full min-w-0 bg-transparent text-2xl font-semibold focus:outline-none"
        />
        <span className="shrink-0 text-sm text-white/45">{unidad}</span>
      </span>
    </label>
  );
}

const aTexto = (n: number | null | undefined) => (n === undefined || n === null || n === 0 ? "" : String(n));

/** Hoja para corregir los datos que pusiste al empezar. */
export function EditarPerfil({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { currentUser: u, editarDatos } = useTreno();
  const p = u.perfilActual;

  const [nombre, setNombre] = useState("");
  const [sede, setSede] = useState("");
  const [dias, setDias] = useState<number[]>([]);
  const [sexo, setSexo] = useState<BodyProfileInput["sexo"]>("hombre");
  const [objetivo, setObjetivo] = useState<GoalType>("recomposicion");
  const [actividad, setActividad] = useState<ActivityLevel>("moderado");
  const [n, setN] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  // Cada vez que se abre, parte de los datos actuales
  useEffect(() => {
    if (!open) return;
    setNombre(u.nombre);
    setSede(u.sedeGym);
    setDias([...u.diasPactadosSemana]);
    setSexo(p.sexo);
    setObjetivo(p.objetivo);
    setActividad(p.nivelActividad);
    setN({
      edad: aTexto(p.edad),
      estaturaCm: aTexto(p.estaturaCm),
      pesoKg: aTexto(p.pesoKg),
      cinturaCm: aTexto(p.cinturaCm),
      cuelloCm: aTexto(p.cuelloCm),
      caderaCm: aTexto(p.caderaCm),
      pechoCm: aTexto(p.pechoCm),
      brazoCm: aTexto(p.brazoCm),
      musloCm: aTexto(p.musloCm),
      pantorrillaCm: aTexto(p.pantorrillaCm),
      grasaPctManual: aTexto(p.grasaPctManual),
    });
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const set = (k: string) => (v: string) => {
    setN((prev) => ({ ...prev, [k]: v }));
    setError("");
  };
  const num = (k: string) => Number(n[k]);
  const opc = (k: string): number | undefined => {
    const t = (n[k] ?? "").trim();
    return t === "" ? undefined : Number(t);
  };

  const guardar = () => {
    const rangos: [string, string, number, number][] = [
      ["edad", "La edad", 14, 90],
      ["estaturaCm", "La estatura", 130, 220],
      ["pesoKg", "El peso", 35, 220],
      ["cinturaCm", "La cintura", 40, 200],
      ["cuelloCm", "El cuello", 20, 70],
    ];
    for (const [k, nombreCampo, min, max] of rangos) {
      const v = num(k);
      if (!Number.isFinite(v) || v < min || v > max) {
        setError(`${nombreCampo} debe estar entre ${min} y ${max}.`);
        return;
      }
    }
    if (sexo === "mujer") {
      const c = num("caderaCm");
      if (!Number.isFinite(c) || c < 50 || c > 200) {
        setError("La cadera debe estar entre 50 y 200 cm.");
        return;
      }
    }
    if (!dias.length) {
      setError("Elige al menos un día de entrenamiento.");
      return;
    }
    const perfil: BodyProfileInput = {
      ...p,
      sexo,
      objetivo,
      nivelActividad: actividad,
      edad: Math.round(num("edad")),
      estaturaCm: num("estaturaCm"),
      pesoKg: num("pesoKg"),
      cinturaCm: num("cinturaCm"),
      cuelloCm: num("cuelloCm"),
      caderaCm: sexo === "mujer" ? num("caderaCm") : p.caderaCm,
      pechoCm: opc("pechoCm"),
      brazoCm: opc("brazoCm"),
      musloCm: opc("musloCm"),
      pantorrillaCm: opc("pantorrillaCm"),
      grasaPctManual: opc("grasaPctManual") ?? null,
    };
    editarDatos({ nombre, sedeGym: sede, diasPactados: dias, perfil });
    onClose();
  };

  const chip = (on: boolean) =>
    `rounded-2xl border px-3.5 py-2.5 text-left text-sm font-semibold transition ${
      on ? "border-accent bg-accent/10" : "border-white/10 bg-white/[0.04] hover:bg-white/[0.08]"
    }`;

  const sedes = GYMS_LIST.includes(sede) || !sede ? GYMS_LIST : [sede, ...GYMS_LIST];

  return (
    <Sheet open={open} onClose={onClose} label="Editar mis datos">
      <SheetHeader eyebrow="Corrige lo que pusiste al empezar" title="Mis datos" onClose={onClose} />

      <label className="mt-5 block">
        <span className="text-sm font-medium text-white/60">Nombre</span>
        <input
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          maxLength={40}
          className="mt-2 w-full rounded-2xl border border-white/12 bg-white/[0.05] px-4 py-3.5 text-base font-semibold focus:border-accent/70 focus:outline-none"
        />
      </label>

      <p className="mt-5 text-sm font-medium text-white/60">Sexo biológico</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {(["hombre", "mujer"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={sexo === s} onClick={() => setSexo(s)} className={`${chip(sexo === s)} capitalize`}>
            {s}
          </button>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <Campo label="Edad" unidad="años" valor={n.edad ?? ""} onChange={set("edad")} />
        <Campo label="Estatura" unidad="cm" valor={n.estaturaCm ?? ""} onChange={set("estaturaCm")} paso={0.5} />
        <Campo label="Peso actual" unidad="kg" valor={n.pesoKg ?? ""} onChange={set("pesoKg")} paso={0.1} />
        <Campo label="Cintura" unidad="cm" valor={n.cinturaCm ?? ""} onChange={set("cinturaCm")} paso={0.5} />
        <Campo label="Cuello" unidad="cm" valor={n.cuelloCm ?? ""} onChange={set("cuelloCm")} paso={0.5} />
        {sexo === "mujer" && <Campo label="Cadera" unidad="cm" valor={n.caderaCm ?? ""} onChange={set("caderaCm")} paso={0.5} />}
      </div>
      <p className="mt-2 text-xs leading-snug text-white/40">
        Si cambias el peso o la cintura, se guarda como tu pesaje de hoy para no alterar tu progreso anterior.
      </p>

      <details className="mt-4 rounded-2xl border border-white/10 px-3.5 py-3">
        <summary className="cursor-pointer text-sm font-semibold text-white/70">Más medidas (opcional)</summary>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <Campo label="Pecho" unidad="cm" valor={n.pechoCm ?? ""} onChange={set("pechoCm")} paso={0.5} opcional />
          <Campo label="Brazo" unidad="cm" valor={n.brazoCm ?? ""} onChange={set("brazoCm")} paso={0.5} opcional />
          <Campo label="Muslo" unidad="cm" valor={n.musloCm ?? ""} onChange={set("musloCm")} paso={0.5} opcional />
          <Campo label="Pantorrilla" unidad="cm" valor={n.pantorrillaCm ?? ""} onChange={set("pantorrillaCm")} paso={0.5} opcional />
          <Campo label="% de grasa medido" unidad="%" valor={n.grasaPctManual ?? ""} onChange={set("grasaPctManual")} paso={0.1} opcional />
        </div>
      </details>

      <p className="mt-5 text-sm font-medium text-white/60">Tu objetivo</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {OBJETIVOS.map((o) => (
          <button key={o.id} type="button" aria-pressed={objetivo === o.id} onClick={() => setObjetivo(o.id)} className={chip(objetivo === o.id)}>
            {o.titulo}
          </button>
        ))}
      </div>

      <p className="mt-5 text-sm font-medium text-white/60">Actividad diaria</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {ACTIVIDADES.map((a) => (
          <button key={a} type="button" aria-pressed={actividad === a} onClick={() => setActividad(a)} className={chip(actividad === a)}>
            <span className="block capitalize">{ACTIVITY_FACTORS[a].label.split(" ")[0]}</span>
            <span className="num block text-xs font-normal text-white/45">×{ACTIVITY_FACTORS[a].factor}</span>
          </button>
        ))}
      </div>

      <p className="mt-5 text-sm font-medium text-white/60">Días que entrenas</p>
      <div className="mt-2 grid grid-cols-7 gap-1.5">
        {DIAS.map((d) => {
          const on = dias.includes(d.id);
          return (
            <button
              key={d.id}
              type="button"
              aria-pressed={on}
              aria-label={d.nombre}
              onClick={() => setDias((prev) => (on ? prev.filter((x) => x !== d.id) : [...prev, d.id]))}
              className={`flex h-11 items-center justify-center rounded-xl border text-sm font-semibold transition ${
                on ? "border-accent bg-accent text-canvas" : "border-white/12 text-white/60"
              }`}
            >
              {d.corto}
            </button>
          );
        })}
      </div>

      <label className="mt-5 block">
        <span className="text-sm font-medium text-white/60">Tu gimnasio</span>
        <select
          value={sede}
          onChange={(e) => setSede(e.target.value)}
          className="mt-2 w-full rounded-2xl border border-white/12 bg-raised px-4 py-3.5 text-sm font-semibold focus:border-accent/70 focus:outline-none"
        >
          {sedes.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>

      {error && (
        <p className="mt-4 rounded-xl bg-danger/10 px-3 py-2 text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}

      <div className="mt-6 grid grid-cols-2 gap-3">
        <button type="button" onClick={onClose} className="rounded-full border border-white/15 py-3.5 text-sm font-semibold transition hover:bg-white/5">
          Cancelar
        </button>
        <button type="button" onClick={guardar} className="rounded-full bg-accent py-3.5 text-sm font-semibold text-canvas shadow-glow transition active:scale-[0.99]">
          Guardar cambios
        </button>
      </div>
    </Sheet>
  );
}
