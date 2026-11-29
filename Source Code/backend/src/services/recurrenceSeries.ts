export type Scope='SINGLE'|'FUTURE'|'ALL';
export type Occurrence={_id:string;recurrenceSeriesId?:string;occurrenceIndex?:number;status:string;startsAt:Date;[key:string]:unknown};

/** Finds an occurrence in an occurrence-index-sorted series using manual binary search. */
export function binarySearchOccurrenceIndex<T extends Occurrence>(items:T[], occurrenceIndex:number): T | undefined {
  let low=0, high=items.length-1;
  while(low<=high){const middle=low+Math.floor((high-low)/2), value=items[middle].occurrenceIndex??-1;if(value===occurrenceIndex)return items[middle];if(value<occurrenceIndex)low=middle+1;else high=middle-1;}
  return undefined;
}

/** Returns selected recurring occurrence(s), using binary search for the selected series position. */
export function affectedOccurrences<T extends Occurrence>(items:T[],seriesId:string,fromId:string,scope:Scope){
  const requested=items.find(x=>String(x._id)===fromId&&x.recurrenceSeriesId===seriesId);
  if(!requested)throw new Error('Occurrence not found');
  const series=items.filter(x=>x.recurrenceSeriesId===seriesId).sort((a,b)=>(a.occurrenceIndex??0)-(b.occurrenceIndex??0));
  const current=binarySearchOccurrenceIndex(series,requested.occurrenceIndex??-1);
  if(!current)throw new Error('Occurrence not found');
  return series.filter(x=>scope==='ALL'||(scope==='SINGLE'?String(x._id)===String(current._id):x.occurrenceIndex!>=current.occurrenceIndex!));}

export function cancelOccurrences<T extends Occurrence>(items:T[],seriesId:string,fromId:string,scope:Scope)
{for(const item of affectedOccurrences(items,seriesId,fromId,scope))item.status='CANCELLED';return items;}
