export function englishValidationMessage(validity={}){
 if(validity.valueMissing)return 'Complete this field.';
 if(validity.typeMismatch)return 'Enter a valid value.';
 if(validity.badInput)return 'Enter a valid number.';
 if(validity.rangeUnderflow||validity.rangeOverflow)return 'Enter a value within the allowed range.';
 if(validity.stepMismatch)return 'Enter a value that matches the required step.';
 if(validity.tooLong||validity.tooShort)return 'Use the required text length.';
 if(validity.patternMismatch)return 'Use the requested format.';
 return 'Check this field.';
}
export function installEnglishValidation(doc){
 doc.addEventListener('invalid',event=>{const field=event.target;if(field?.setCustomValidity&&!field.validity.customError)field.setCustomValidity(englishValidationMessage(field.validity));},true);
 doc.addEventListener('input',event=>event.target?.setCustomValidity?.(''),true);
 doc.addEventListener('change',event=>event.target?.setCustomValidity?.(''),true);
}
