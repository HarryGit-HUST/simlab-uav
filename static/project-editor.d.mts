export type Project = {entry:string;files:Record<string,string>};
export function askForm(title:string,fields:{name:string;label:string;type?:string;value?:string;required?:boolean;options?:[string,string][] }[],confirm?:string):Promise<Record<string,any>|null>;
export function editProject(project:Project,save:(project:Project)=>unknown):Promise<void>;
export function describeEnvironment(info:any):void;
