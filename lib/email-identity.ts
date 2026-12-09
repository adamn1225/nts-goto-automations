const primaryDomain="ntslogistics.com";
const aliasDomain="nationwidetransportservices.com";
export function normalizedEmail(value:string){
 const email=value.trim().toLowerCase();
 if(email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||email.split("@").length!==2)throw new Error("Enter a valid email address.");
 return email;
}
export function canonicalEmail(value:string){const email=normalizedEmail(value);const [name,domain]=email.split("@");return domain===aliasDomain?`${name}@${primaryDomain}`:email;}
export function emailAliases(value:string){const email=canonicalEmail(value);return email.endsWith(`@${primaryDomain}`)?[email,email.replace(`@${primaryDomain}`,`@${aliasDomain}`)]:[email];}
export function uniqueMailboxes(emails:string[]){return [...new Map(emails.map(e=>[canonicalEmail(e),normalizedEmail(e)])).values()];}
