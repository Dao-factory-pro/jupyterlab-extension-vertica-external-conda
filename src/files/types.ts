import type { CsvCell } from './csv';

/** Ecriture et lecture de fichiers sur le disque du serveur Jupyter (lot 9). */

export interface ISaveOptions {
  kind: 'csv' | 'sql';
  /** Debut du nom propose (`schema.objet_preview`, `requete`...), sans date ni extension. */
  baseName: string;
  /** Texte a ecrire (SQL) ; pour un CSV, il est construit a partir de `csv` apres verification. */
  text?: string;
  /** Donnees d'un export CSV : analysees (E-05) puis ecrites selon les options choisies. */
  csv?: { header: string[]; rows: CsvCell[][] };
  /** Nombre de valeurs tronquees par le serveur, a signaler dans la notification (EXG-L9-04). */
  truncated?: number;
}

export interface IFileService {
  /** Demande le nom, ecrit dans le repertoire courant sans ecraser, notifie ; renvoie le chemin ou null. */
  saveText(options: ISaveOptions): Promise<string | null>;
  /** Affiche le selecteur de fichiers et renvoie le texte et le chemin du fichier choisi, ou null. */
  pickSqlText(): Promise<{ text: string; path: string } | null>;
}
