import "server-only";
import blind from "@/content/bench/blind.json";
import history from "@/content/bench/history.json";
import season from "@/content/bench/season.json";
import study from "@/content/bench/study.json";
import year from "@/content/bench/year.json";

export const evidence = { blind, history, season, study, year };
export type Evidence = typeof evidence;
